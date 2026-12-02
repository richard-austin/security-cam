package com.securitycam.beans

import com.securitycam.mediaserverutils.Stream
import com.securitycam.services.LogService
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.stereotype.Component
import org.springframework.web.socket.CloseStatus
import org.springframework.web.socket.WebSocketSession
import org.springframework.web.socket.handler.BinaryWebSocketHandler

@Component
class MediaStreamHandler extends BinaryWebSocketHandler {
    LogService logService
    // Global registry mapping suuid -> Set of listening browser sessions
    Streams streams
    @Autowired
    MediaStreamHandler(LogService logService, Streams streams) {
        this.streams = streams
        this.logService = logService
    }

    @Override
    void afterConnectionEstablished(WebSocketSession session) throws Exception {
        String suuid = getSuuid(session)
        streams.addClient(session, suuid)
    }

    @Override
    void afterConnectionClosed(WebSocketSession session, CloseStatus status) throws Exception {
        String suuid = getSuuid(session)
        streams.removeClient(session, suuid)
    }

    private static String getSuuid(WebSocketSession session) {
        URI uri = session.getUri()
        if (uri == null || uri.getQuery() == null) return null
        return Arrays.stream(uri.getQuery().split("&"))
                .map(param -> param.split("="))
                .filter(pair -> pair.length > 1 && "suuid".equals(pair[0]))
                .map(pair -> pair[1])
                .findFirst()
                .orElse(null)
    }
}
