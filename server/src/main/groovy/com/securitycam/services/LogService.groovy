package com.securitycam.services

import ch.qos.logback.classic.Level
import ch.qos.logback.classic.Logger
import com.proxy.ILogService
import com.securitycam.configuration.Config
import org.slf4j.LoggerFactory
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.stereotype.Service
import jakarta.annotation.PostConstruct

@Service
class LogService implements ILogService {

    Logger cam = null
    Config config

    @Autowired
    LogService(Config config) {
        this.config = config
        cam = (Logger) LoggerFactory.getLogger('CAM')
        LogService.logger = cam
    }

    static Logger logger = null

    void setLogLevel(String level)
    {
        cam.setLevel(level=='INFO' ? Level.INFO :
                     level=='DEBUG' ? Level.DEBUG :
                     level=='TRACE' ? Level.TRACE :
                     level=='WARN' ? Level.WARN :
                     level=='ERROR' ? Level.ERROR : Level.OFF)
    }

    @PostConstruct
    def initialise() {
        setLogLevel(config.logLevel as String)
    }
}
