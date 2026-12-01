package com.securitycam.mediaserverutils

import com.securitycam.services.LogService
import io.github.webtransport4j.api.WebTransportSession

import java.util.concurrent.ConcurrentHashMap

class WebTransportDispatchStream {
    String suuid
    GOPCache cache
    private final gopCacheSize = 200
    private final String codecString
    private isAudio
    private LogService logService

    Map<WebTransportSession, WebTransportClientStream> clients

    WebTransportDispatchStream(String suuid, String codecString, boolean isAudio, LogService logService) {
        this.logService = logService
        this.isAudio = isAudio
        this.suuid = suuid
        cache = !isAudio ? new GOPCache(gopCacheSize) : null
        clients = new ConcurrentHashMap<>()
        this.codecString = codecString
    }

    void addClient(WebTransportSession session) {
        if (!clients.containsKey(session)) {
           clients.put(session, new WebTransportClientStream(session, cache, codecString, logService))
        }
    }

    void removeClient(WebTransportSession session) {
        if(clients.containsKey(session)) {
            def x = clients.get(session)
            x.close()
            clients.remove(session)
        }

    }

    /**
     * put for video
     * @param pkt
     * @param isKeyFrame
     */
    void put(byte[] pkt, boolean isKeyFrame) {
        cache.put(pkt, isKeyFrame)
        clients.forEach { key, client ->
            {
                client.put(pkt)
            }
        }
    }

    /**
     * put for audio
     * @param pkt
     */
    void put(byte[] pkt) {
        clients.forEach { key, client ->
            {
                client.putAudio(pkt)
            }
        }
    }
}
