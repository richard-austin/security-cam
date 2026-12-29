package com.securitycam.mediaserverutils

import com.securitycam.services.LogService
import org.springframework.web.socket.BinaryMessage
import org.springframework.web.socket.WebSocketSession

import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

class ClientStream implements IClientStream{
    WebSocketSession session
    PacketQueue queue

    ExecutorService outputThread = null
    byte[] firstPacket
    boolean firstPacketSent = false
    LogService logService

    ClientStream(WebSocketSession session, GOPCache cache, String codecString, LogService logService) {
        this.logService = logService
        byte[] codecBytes = codecString.getBytes()
        firstPacket = new byte[1 + codecBytes.length]
        firstPacket[0] = 9

        for (int i = 1; i < codecBytes.length + 1; i++) {
            firstPacket[i] = codecBytes[i - 1]
        }
        this.session = session
        if (cache != null) {
            this.queue = new PacketQueue(cache, codecString)
            outputThread = Executors.newSingleThreadExecutor()
            outputThread.submit(() -> {
                for (; ;) {
                    if (!session.isOpen())
                        break
                    session.sendMessage((queue.getNextPacket()))
                }
            })
        }

    }

    void put(byte[] pkt) {
        queue.putPacket(pkt)
    }

    void close() {
        if (outputThread != null)
            outputThread.shutdownNow()
    }

    void putAudio(byte[] pkt) {
        try {
            if (session.isOpen()) {
                if (!firstPacketSent) {
                    session.sendMessage(new BinaryMessage(firstPacket))
                    firstPacketSent = true
                } else
                    session.sendMessage(new BinaryMessage(pkt))
            }
        }
        catch (Exception ex) {
            logService.cam.error("${ex.getClass().getName()} in putAudio: ${ex.getMessage()}")
        }
    }
}
