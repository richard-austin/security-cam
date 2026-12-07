package com.securitycam.mediaserverutils;

import com.securitycam.beans.Streams;
import com.securitycam.services.UtilsService;
import io.github.webtransport4j.api.*;
import io.github.webtransport4j.server.WebTransportConfig;
import org.jspecify.annotations.NonNull;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.Arrays;
import java.util.Queue;
import java.util.concurrent.*;

/**
 * Handler for testing WebTransport protocol features.
 */
public class WebTransportStreamHandler implements WebTransportHandler {

    private static final Logger logger = LoggerFactory.getLogger(WebTransportStreamHandler.class);
    Streams streams;
    private UtilsService utilsService;


    private static final int DEFAULT_MAX_DELAYED_TASKS = 64;
    private static final ScheduledExecutorService SHARED_DELAY_SCHEDULER = Executors.newScheduledThreadPool(Math.clamp(Runtime.getRuntime().availableProcessors(), 1, 2), r -> {
        Thread t = new Thread(r, "wt-test-delay-worker");
        t.setDaemon(true);
        return t;
    });

    private final Semaphore delayAdmissionSemaphore;
    private final int maxDelayedTasks;
    // CONNECT stream IDs can repeat across connections; retain the owning session as the key.
    private final ConcurrentHashMap<WebTransportSession, WebTransportStreamHandler.AckStreamState> sessionAckStreams = new ConcurrentHashMap<>();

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
    public WebTransportStreamHandler(Streams streams, UtilsService utilsService) {
        this.streams = streams;
        this.utilsService = utilsService;
        this(SHARED_DELAY_SCHEDULER, WebTransportConfig.getInt("webtransport4j.test.handler.max_delayed_tasks", DEFAULT_MAX_DELAYED_TASKS));
    }

    /**
     * Constructor with custom scheduler and admission capacity.
     *
     * @param maxDelayedTasks maximum concurrent delayed tasks admitted
     */
    private WebTransportStreamHandler(ScheduledExecutorService ignored, int maxDelayedTasks) {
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
        //  logger.info("🟢 [TEST HANDLER] New WebTransport Session Ready. Path: {} | Session Stream ID: {}", session.path(), session.getSessionStreamId());

        final String[] pathParts = session.path().split("&");
        if (pathParts.length != 2) {
            logger.error("Incorrectly formed URL when opening a WebTransport stream {}", session.path());
            return;
        }
        String suuid = getSuuid(pathParts[0]);
        if (utilsService.validateAccessToken(pathParts[1]))
            streams.addClient(session, suuid);
        else
            session.close();
    }

    @Override
    public void onSessionClosed(@NonNull WebTransportSession session) {
        final String[] pathParts = session.path().split("&");
        if (pathParts.length != 2) {
            logger.error("Incorrectly formed URL found in onSessionClose{}", session.path());
            // pathParts[0] may contain the suuid if the pathParts is not the normal length
            if (pathParts.length < 1)
                return;
        }
        String suuid = getSuuid(pathParts[0]);
        streams.removeClient(session, suuid);
        try {
            session.drain();
        } catch (Exception ex) {
            logger.error("{} in onSessionClosed: {}", ex.getClass().getName(), ex.getMessage());
        }
        //      logger.info("🔴 [TEST HANDLER] WebTransport Session Closed. Path: {} | Session Stream ID: {}", session.path(), session.getSessionStreamId());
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
        session.createUniStream().thenAccept(ackStream -> ackStream.writeText(replyText).thenRun(ackStream::close));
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
