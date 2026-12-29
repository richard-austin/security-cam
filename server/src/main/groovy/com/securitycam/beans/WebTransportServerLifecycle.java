package com.securitycam.beans;

import com.securitycam.mediaserverutils.WebTransportStreamHandler;
import com.securitycam.services.UtilsService;
import io.github.webtransport4j.server.WebTransportServer;
import io.github.webtransport4j.spring.SpringWebTransportServerLifecycle;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.SmartLifecycle;
import org.springframework.stereotype.Component;

/**
 * Spring {@link SmartLifecycle} wrapper for {@link WebTransportServer}. Automatically starts the
 * WebTransport server on Spring application startup and gracefully stops it during application
 * context shutdown.
 */
@Component
public class WebTransportServerLifecycle extends SpringWebTransportServerLifecycle {

    private static final Logger logger =
            LoggerFactory.getLogger(WebTransportServerLifecycle.class);

    private final WebTransportServer server;

    /**
     * Constructs lifecycle manager for the provided WebTransportServer.
     *
     * @param server the server instance to manage
     */
    @Autowired
    public WebTransportServerLifecycle(WebTransportServer server, Streams streams, UtilsService utilsService) {
        super(server);
        this.server = server;
        server.registerHandler("/stream", new WebTransportStreamHandler(streams, utilsService));
    }

    @Override
    public void start() {
        try {
            logger.info("🌱 Starting WebTransport server via Spring SmartLifecycle...");
            server.start();
//      running = true;
            logger.info("✅ WebTransport server started successfully on port {}", server.getPort());
        } catch (Exception e) {
            logger.error("❌ Failed to start WebTransport server via Spring SmartLifecycle", e);
            throw new IllegalStateException("Failed to start WebTransport server", e);
        }
    }

    @Override
    public void stop() {
        if (!super.isRunning()) {
            return;
        }
        logger.info("🌱 Stopping WebTransport server via Spring SmartLifecycle...");
        try {
            server.stop();
        } finally {
//      running = false;
        }
    }

    @Override
    public void stop(Runnable callback) {
        try {
            stop();
        } finally {
            callback.run();
        }
    }

    @Override
    public boolean isRunning() {
        return super.isRunning() && server.isRunning();
    }

    @Override
    public boolean isAutoStartup() {
        return super.isAutoStartup();
    }

    @Override
    public int getPhase() {
        return super.getPhase();
    }

    public WebTransportServer getServer() {
        return server;
    }
}
