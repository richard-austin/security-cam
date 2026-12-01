package com.securitycam.mediaserverutils;

import com.securitycam.services.LogService;
import io.github.webtransport4j.api.*;
import io.github.webtransport4j.server.WebTransportConfig;
import org.jspecify.annotations.NonNull;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.Arrays;
import java.util.Map;
import java.util.Queue;
import java.util.concurrent.*;

import static io.github.webtransport4j.api.StreamPriority.MAX_URGENCY;

/**
 * Handler for testing WebTransport protocol features.
 */
public class WebTransportStreamHandler implements WebTransportHandler {

    private static final Logger logger = LoggerFactory.getLogger(WebTransportStreamHandler.class);
    private LogService logService = null;
    Map<String, WebTransportDispatchStream> streams = new ConcurrentHashMap<>();

    private static final int DEFAULT_MAX_DELAYED_TASKS = 64;
    private static final ScheduledExecutorService SHARED_DELAY_SCHEDULER = Executors.newScheduledThreadPool(Math.min(2, Math.max(1, Runtime.getRuntime().availableProcessors())), r -> {
        Thread t = new Thread(r, "wt-test-delay-worker");
        t.setDaemon(true);
        return t;
    });

    private final ScheduledExecutorService delayScheduler;
    private final Semaphore delayAdmissionSemaphore;
    private final int maxDelayedTasks;
    // CONNECT stream IDs can repeat across connections; retain the owning session as the key.
    private final ConcurrentHashMap<WebTransportSession, WebTransportStreamHandler.AckStreamState> sessionAckStreams = new ConcurrentHashMap<>();

    public void setLogger(LogService logService) {
        this.logService = logService;
    }

    private static final class AckStreamState {
        private final CompletableFuture<WebTransportStream> stream = new CompletableFuture<>();
        private final Queue<byte[]> pendingWrites = new ArrayDeque<>();
        private boolean draining;

        private void write(byte[] bytes, long sessionId) {
            synchronized (this) {
                pendingWrites.add(bytes);
                if (draining) {
                    return;
                }
                draining = true;
            }

            // One callback drains the FIFO; independent future callbacks have no ordering guarantee.
            stream.whenComplete((ackStream, creationErr) -> {
                while (true) {
                    byte[] next;
                    synchronized (this) {
                        next = pendingWrites.poll();
                        if (next == null) {
                            draining = false;
                            return;
                        }
                    }
                    if (creationErr != null) {
                        logger.error("❌ Failed to create or obtain ack uni stream for session {}", sessionId, creationErr);
                        continue;
                    }
                    try {
                        ackStream.write(next).whenComplete((res, err) -> {
                            if (err != null) {
                                logger.error("❌ Failed to write to cached ack uni stream for session {}", sessionId, err);
                            }
                        });
                    } catch (Throwable t) {
                        logger.error("❌ Failed to write to cached ack uni stream for session {}", sessionId, t);
                    }
                }
            });
        }
    }

    /**
     * Default constructor using shared scheduler and configured max delayed tasks.
     */
    public WebTransportStreamHandler() {
        this(SHARED_DELAY_SCHEDULER, WebTransportConfig.getInt("webtransport4j.test.handler.max_delayed_tasks", DEFAULT_MAX_DELAYED_TASKS));
    }

    /**
     * Constructor with custom scheduler and admission capacity.
     *
     * @param delayScheduler  dedicated scheduler for delayed tasks
     * @param maxDelayedTasks maximum concurrent delayed tasks admitted
     */
    public WebTransportStreamHandler(ScheduledExecutorService delayScheduler, int maxDelayedTasks) {
        this.delayScheduler = delayScheduler;
        this.maxDelayedTasks = maxDelayedTasks;
        this.delayAdmissionSemaphore = new Semaphore(maxDelayedTasks);
    }

    /**
     * Returns the number of currently available delayed task admission permits.
     */
    public int getAvailableDelayPermits() {
        return delayAdmissionSemaphore.availablePermits();
    }

    @Override
    public void onSessionReady(@NonNull WebTransportSession session) {
        logger.info("🟢 [TEST HANDLER] New WebTransport Session Ready. Path: {} | Session Stream ID: {}", session.path(), session.getSessionStreamId());
        String suuid = getSuuid(session.path());
        WebTransportDispatchStream wtds = streams.get(suuid);
        if(wtds != null)
            wtds.addClient(session);
    }

    @Override
    public void onSessionClosed(@NonNull WebTransportSession session) {
        String suuid = getSuuid(session.path());
        WebTransportDispatchStream wtds = streams.get(suuid);
        wtds.removeClient(session);
        try {
            session.drain();
        }
        catch(Exception ex) {
            logger.error("{} in onSessionClosed: {}", ex.getClass().getName(), ex.getMessage());
        }
        logger.info("🔴 [TEST HANDLER] WebTransport Session Closed. Path: {} | Session Stream ID: {}", session.path(), session.getSessionStreamId());
    }

    @Override
    public void onIncomingStream(@NonNull WebTransportSession session, @NonNull WebTransportStream stream) {
        boolean isBidi = stream.isBidirectional();
        logger.info("📥 [TEST HANDLER] New client-initiated stream received. ID: {} | Type: {}", stream.streamId(), (isBidi ? "BIDIRECTIONAL" : "UNIDIRECTIONAL"));
    }

    @Override
    public void onDatagramReceived(@NonNull WebTransportSession session, @NonNull WebTransportBuffer data) {
        String content = new String(data.readBytes(), StandardCharsets.UTF_8);
        logger.info("☄️ [TEST HANDLER] Received Datagram: {}", content);

        // Echo back the datagram package to the client via a Uni Stream
        String replyText = "ACK DG: " + content;
        session.createUniStream().thenAccept(ackStream -> {
            ackStream.writeText(replyText).thenRun(ackStream::close);
        });
    }

    public void addStream(String suuid, String codecString) {
        if(!streams.containsKey(suuid))
            streams.put(suuid, new WebTransportDispatchStream(suuid, codecString, false, logService));
    }

    public void addAudioStream(String suuid, String json) {
        if(!streams.containsKey(suuid))
            streams.put(suuid, new WebTransportDispatchStream(suuid, json, true, logService));
    }

    /**
     * sendPacket for video
     */
    public void sendPacket(String suuid, byte[] packetData, boolean isKeyFrame) {
        streams.get(suuid).put(packetData, isKeyFrame);
    }

    /**
     *   sendPacket for audio
     */
    public void sendPacket(String suuid, byte[] packetData) {
        streams.get(suuid).put(packetData);
    }
    private static String getSuuid(String uri) {
        if (uri == null) return null;
        return Arrays.stream(uri.split("\\?"))
                .map(param -> param.split("="))
                .filter(pair -> pair.length > 1 && "suuid".equals(pair[0]))
                .map(pair -> pair[1])
                .findFirst()
                .orElse(null);
    }
}
