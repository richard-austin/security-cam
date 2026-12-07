package com.securitycam.configuration

import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.context.properties.ConfigurationProperties
import org.springframework.context.annotation.Configuration


@Configuration
@ConfigurationProperties(prefix = "app.motion")
class Motion {
    String configDir
    String maskFileDir
    String recordingDir
}

@Configuration
@ConfigurationProperties(prefix = "nvrwebserver")
class NVRWebServer {
    int port
}

@Configuration
@ConfigurationProperties(prefix = "cloudproxy")
class CloudProxy {
    boolean enabled
    String productKeyPath
    String cloudActiveMQUrl
    String activeMQInitQueue
    String webServerForCloudProxyHost
    int webServerForCloudProxyPort
    String logFileName
    String logLevel
}

@Configuration
@ConfigurationProperties(prefix = "mail.smtp")
class Smtp {
    String configFile
}

@Configuration
@ConfigurationProperties(prefix = "smtp")
class Mail {
    Smtp smtp

    @Autowired
    Mail(Smtp smtp) {
     this.smtp = smtp
    }
}

@Configuration
@ConfigurationProperties(prefix = "app")
class Config {
    String camerasHomeDirectory
    String appHomeDirectory
    String recordingsHomeDirectory
    String myipFileLocation
    String logFileName
    String logLevel
    int camAdminHostPort

    Motion motion
    NVRWebServer nvrWebServer
    CloudProxy cloudProxy
    Mail mail

    @Autowired
    Config(Motion motion, NVRWebServer nvrWebServer, CloudProxy cloudProxy, Mail mail) {
        this.motion = motion
        this.nvrWebServer = nvrWebServer
        this.cloudProxy = cloudProxy
        this.mail = mail
    }
}
