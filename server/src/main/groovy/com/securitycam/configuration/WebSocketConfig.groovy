package com.securitycam.configuration

import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import org.springframework.messaging.simp.config.ChannelRegistration
import org.springframework.messaging.simp.config.MessageBrokerRegistry
import org.springframework.scheduling.concurrent.ThreadPoolTaskScheduler
import org.springframework.web.socket.config.annotation.EnableWebSocketMessageBroker
import org.springframework.web.socket.config.annotation.StompEndpointRegistry
import org.springframework.web.socket.config.annotation.WebSocketMessageBrokerConfigurer
import org.springframework.web.socket.config.annotation.WebSocketTransportRegistration

@Configuration
@EnableWebSocketMessageBroker
class WebSocketConfig implements WebSocketMessageBrokerConfigurer {

    @Bean
    ThreadPoolTaskScheduler webSocketHeartbeatScheduler() {
        ThreadPoolTaskScheduler scheduler = new ThreadPoolTaskScheduler()
        scheduler.setPoolSize(1)
        scheduler.setThreadNamePrefix("wss-heartbeat-thread-")
        scheduler.initialize()
        return scheduler
    }

    @Override
    void configureMessageBroker(MessageBrokerRegistry registry) {
        registry.enableSimpleBroker("/topic")
                .setTaskScheduler(webSocketHeartbeatScheduler())
                .setHeartbeatValue([15000L, 15000L] as long[]) // 15s instead of 120s
        registry.setApplicationDestinationPrefixes("/app")
    }

    @Override
    void configureClientOutboundChannel(ChannelRegistration registration) {
        // Prevent unbounded memory growth if a client stalls
        registration.taskExecutor()
                .corePoolSize(2)
                .maxPoolSize(4)
                .queueCapacity(500)
    }

    @Override
    void configureWebSocketTransport(WebSocketTransportRegistration registry) {
        // Drop stalled connections that take > 10s or buffer > 512KB
        registry.setSendTimeLimit(10 * 1000)
        registry.setSendBufferSizeLimit(512 * 1024)
    }

    @Override
    void registerStompEndpoints(StompEndpointRegistry registry) {
        registry.addEndpoint("/stomp").setAllowedOriginPatterns("*")
        registry.addEndpoint("/audio").setAllowedOriginPatterns("*")
    }
}
