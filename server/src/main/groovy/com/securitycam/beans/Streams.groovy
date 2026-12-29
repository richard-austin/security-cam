package com.securitycam.beans

import com.securitycam.mediaserverutils.ClientStream
import com.securitycam.mediaserverutils.IClientStream
import com.securitycam.mediaserverutils.Stream
import com.securitycam.mediaserverutils.WebTransportClientStream
import com.securitycam.services.LogService
import io.github.webtransport4j.api.WebTransportSession
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.stereotype.Component
import org.springframework.web.socket.WebSocketSession

import java.util.concurrent.ConcurrentHashMap

@Component
class Streams {
    private Map<String, Stream> streams
    private LogService logService

    @Autowired
    Streams(LogService logService) {
        this.logService = logService
        streams = new ConcurrentHashMap<String, Stream>()
    }

    void clear() {
        streams.clear()
    }

    void addStream(String suuid, String codecString) {
        if (!streams.containsKey(suuid))
            streams.put(suuid, new Stream(suuid, codecString, false, logService))
    }

    void addAudioStream(String suuid, String json) {
        if (!streams.containsKey(suuid))
            streams.put(suuid, new Stream(suuid, json, true, logService))
    }

    void removeStream(String suuid) {
        if(streams.containsKey(suuid)) {
            Stream stream = streams.get(suuid)
            stream.removeAllClients()
            streams.remove(suuid)
        }
    }

    void addClient(WebSocketSession session, String suuid) {
        if (streams.containsKey(suuid)) {
            def stream = streams[suuid]
            stream.addClient(session)
        }
    }

    void addClient(WebTransportSession session, String suuid) {
        if (streams.containsKey(suuid)) {
            def stream = streams.get(suuid)
            stream.addClient(session)
        }
    }

    void removeClient(WebSocketSession session, String suuid) {
        if(streams.containsKey(suuid)) {
            def stream = streams.get(suuid)
            stream.removeClient(session)
        }
    }

    void removeClient(WebTransportSession session, String suuid) {
        if(streams.containsKey(suuid)) {
            def stream = streams.get(suuid)
            stream.removeClient(session)
        }
    }

    /**
     * sendPacket for video
     */
    void sendPacket(String suuid, byte[] packetData, boolean isKeyFrame) {
        streams[suuid].put(packetData, isKeyFrame)
    }

    /**
     *   sendPacket for audio
     */
    void sendPacket(String suuid, byte[] packetData) {
        streams[suuid].put(packetData)
    }
}
