package com.securitycam.mediaserverutils

import com.securitycam.services.LogService
import io.github.webtransport4j.api.WebTransportSession
import io.github.webtransport4j.api.WebTransportStream

import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

class WebTransportClientStream {
    WebTransportSession session
    PacketQueue queue

    ExecutorService outputThread = null
    byte[] firstPacket
    boolean firstPacketSent = false
    LogService logService

    WebTransportClientStream(WebTransportSession session, GOPCache cache, String codecString, LogService logService) {
        this.logService = logService
        this.session = session
        byte[] codecBytes = codecString.getBytes()
        firstPacket = new byte[1 + codecBytes.length]
        firstPacket[0] = 9

        for (int i = 1; i < codecBytes.length + 1; i++) {
            firstPacket[i] = codecBytes[i - 1]
        }
        if (cache != null) {
            this.queue = new PacketQueue(cache, codecString)
            outputThread = Executors.newSingleThreadExecutor()
            boolean running = true
            outputThread.submit(() -> {
                for (; running ;) {
                    def packet = queue.getNextPacket()
                    if (packet != null) {
                        byte[] data = new byte[packet.getPayloadLength()]
                        packet.payload.get(data)
                        if(!session.isOpen())
                            break

                        session.createUniStream().whenComplete((stream, err) -> {
                            if (err == null) {
                                stream.write(data).whenComplete((res, writeErr) -> {
                                    if (writeErr != null) {
                                         logService.cam.error("   ❌ Failed to write to server uni stream", writeErr)
                                    }
                                    stream.close()
                                    running = false
                                })
                            }
                            else {
                                logService.cam.error("   ❌ Failed to create server-initiated unidirectional stream $err")
                                running = false
                            }
                        })
                    }
                }
            })
        }

    }

    void put(byte[] pkt) {
        queue.putPacket(pkt)
    }

    void close() {
        if (outputThread != null)
            outputThread.shutdown()
    }

    void putAudio(byte[] pkt) {
        try {
            if (session.isOpen()) {
                if (!firstPacketSent) {
                    session.sendDatagram(firstPacket)
                    firstPacketSent = true
                } else
                    session.sendDatagram(pkt)
            }
        }
        catch (Exception ex) {
            logService.cam.error("${ex.getClass().getName()} in putAudio: ${ex.getMessage()}")
        }
    }
}
