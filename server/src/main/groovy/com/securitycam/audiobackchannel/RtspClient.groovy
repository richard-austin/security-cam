package com.securitycam.audiobackchannel

import com.securitycam.controllers.Camera
import com.securitycam.enums.PassFail
import com.securitycam.interfaceobjects.MessageCallback
import com.securitycam.interfaceobjects.ObjectCommandResponse
import com.securitycam.interfaceobjects.OnReady
import com.securitycam.services.LogService
import io.netty.bootstrap.Bootstrap
import io.netty.channel.Channel
import io.netty.channel.ChannelInitializer
import io.netty.channel.ChannelPipeline
import io.netty.channel.EventLoopGroup
import io.netty.channel.nio.NioEventLoopGroup
import io.netty.channel.socket.SocketChannel
import io.netty.channel.socket.nio.NioSocketChannel
import io.netty.handler.codec.http.HttpObjectAggregator
import io.netty.handler.codec.rtsp.RtspDecoder
import io.netty.handler.codec.rtsp.RtspEncoder
import org.bytedeco.ffmpeg.global.avcodec
import org.bytedeco.ffmpeg.global.avutil
import org.bytedeco.javacv.FFmpegFrameGrabber
import org.bytedeco.javacv.FFmpegFrameRecorder
import org.bytedeco.javacv.FFmpegLogCallback
import org.bytedeco.javacv.Frame


import java.util.concurrent.BlockingQueue
import java.util.concurrent.LinkedTransferQueue
import java.util.concurrent.TimeUnit

class RtspClient {
    private final String username
    private final String password
    private final String host
    private final int port
    private final Camera cam
    private final String url
    private final boolean discoveryMode
    private volatile boolean isStreaming = false
    private Thread audioStreamThread

    Channel ch
    EventLoopGroup workerGroup
    LogService logService

    BackchannelClientHandler handler = null
    final BlockingQueue awaitLock = new LinkedTransferQueue<ObjectCommandResponse>()
    final ObjectCommandResponse response = new ObjectCommandResponse()

    RtspClient(String host, int port, String username, String password, LogService logService, Camera cam = null) {
        this.username = username
        this.password = password
        this.host = host
        this.port = port
        url = "rtsp://" + host + ":" + port.toString()
        this.logService = logService
        this.cam = cam
        this.discoveryMode = cam != null
    }

    void start() {
        try {
            Bootstrap rtspClient = new Bootstrap()
            handler = new BackchannelClientHandler(url, awaitLock, response)
            handler.discoveryMode = discoveryMode
            handler.setMessageCallback(new MessageCallback() {
                @Override
                void callback(String message, Throwable ex) {
                  //  System.out.println(message)
                    if (ex != null) {
                        System.out.println(ex.getClass().getName() + ": " + ex.getMessage())
                    }
                }
            })
            workerGroup = new NioEventLoopGroup(1) // todo: avoid possible nonceCount race
            rtspClient.group(workerGroup).channel(NioSocketChannel.class)
                    .handler(new ChannelInitializer<SocketChannel>() {
                        @Override
                        protected void initChannel(SocketChannel ch1) {
                            ChannelPipeline p = ch1.pipeline()
                            p.addLast("encoder", new RtspEncoder())
                            p.addLast("decoder", new RtspDecoder())
                            p.addLast("aggregator", new HttpObjectAggregator(4 * 1024))
                            p.addLast(new NettyHttpAuthenticator(username, password, logService))
                            p.addLast(handler)
                        }
                    })
            rtspClient.remoteAddress(host, port)
            rtspClient.validate()
            try {
                ch = rtspClient.connect().sync().channel()
                if (!discoveryMode) {
                    handler.setOnReady(new OnReady() {
                        @Override
                        void ready(BackchannelClientHandler h) {
                            String localAddr
                            // Get preferred local address
                            try (final DatagramSocket socket = new DatagramSocket()) {
                                socket.connect(InetAddress.getByName("8.8.8.8"), 10002)
                                localAddr = socket.getLocalAddress().getHostAddress()
                            }

                            // Route FFmpeg's internal C logs to your SLF4J/logging framework
                            FFmpegLogCallback.set()
                            avutil.av_log_set_level(avutil.AV_LOG_INFO)

                            int localPort = h.vacantPorts.port1 as int
                            int targetSampleRate = h.getRTPAudioClockRate().toString().toInteger()
                            String encoding = h.getRTPAudioEncoding()
                            String inputUrl = "tcp://localhost:8881"
                            String outputUrl = "rtp://${host}:${h.getServerPort()}?localaddr=${localAddr}&localrtpport=${localPort}&streamtype=unicast"

                            logService.cam.info("Starting backchannel: port=${localPort}, targetSampleRate=${targetSampleRate}, encoding=${encoding}, url=${outputUrl}")

                            isStreaming = true
                            audioStreamThread = Thread.start(() -> {
                                FFmpegFrameGrabber grabber = new FFmpegFrameGrabber(inputUrl)
                                FFmpegFrameRecorder recorder = new FFmpegFrameRecorder(outputUrl, 1)

                                try {
                                    grabber.setOption("probesize", "32")
                                    grabber.setOption("analyzeduration", "0")
                                    grabber.start()

                                    recorder.setFormat("rtp")
                                    recorder.setSampleRate(targetSampleRate)
                                    recorder.setAudioChannels(1)
                                    recorder.setAudioCodec(encoding == "PCMU" ? avcodec.AV_CODEC_ID_PCM_MULAW : avcodec.AV_CODEC_ID_PCM_ALAW)
                                    recorder.setOption("payload_type", encoding == "PCMU" ? "0" : "8")
                                    int payloadBytes = (int) (targetSampleRate / 50) // 160 bytes at 8kHz, 320 bytes at 16kHz
                                    recorder.setOption("pkt_size", String.valueOf(12 + payloadBytes))
                                    recorder.setOption("rtpflags", "skip_rtcp")
                                    recorder.setOption("flush_packets", "1")

                                    recorder.start()
                                    logService.cam.info("Recorder started with sampleRate=${recorder.getSampleRate()}")

                                    Frame frame = null
                                    while (isStreaming && (frame = grabber.grabSamples()) != null) {
                                        if (frame.samples != null && frame.samples.length > 0) {
                                            recorder.recordSamples(frame.sampleRate, frame.audioChannels, frame.samples)
                                        }
                                    }
                                } catch (Exception e) {
                                    logService.getCam().error("Error during JavaCV RTP audio streaming", e)
                                } finally {
                                    try {
                                        recorder?.stop()
                                        recorder?.release()
                                        grabber?.stop()
                                        grabber?.release()
                                    } catch (Exception ignored) {}
                                }
                            })

                            logService.getCam().info("RTSPClient ready, backchannel stream set up with ${h.getRTPAudioEncoding()}")
                            awaitLock.put(response)
                        }
                    })
                } else {
                    handler.setOnReady(new OnReady() {
                        @Override
                        void ready(BackchannelClientHandler handler) {
                            if (cam != null) {
                                cam.backchannelAudioSupported = handler.backchannelAudioSupported
                                // Was there ever a good reason to do this?
                             //   cam.rtspTransport = handler.backchannelAudioSupported ? "udp" : "tcp"
                            }
                            awaitLock.put(response)
                        }
                    })
                }
                handler.start(ch)
            } catch (Exception e) {
                System.out.println(e.getClass().getName() + ": in start, " + e.getMessage() + "\n" + e.getStackTrace())
            }
        }
        catch (Exception ex) {
            System.out.println("${ex.getClass().getName()}: ${ex.getMessage()}")
        }
    }

    // Wait till complete then return the response
    ObjectCommandResponse await() {
        def response = awaitLock.poll(10000, TimeUnit.MILLISECONDS)
        if(response == null) {
            response = new ObjectCommandResponse()
            response.status = PassFail.FAIL
            response.error = "RTSP backchannel client has timed out"
        }
        response
    }

    void stop() {
        handler.endSession()
        // Stop the ffmpeg process
        isStreaming = false
        if(audioStreamThread)
            audioStreamThread.join()
         ch?.close()?.sync()
        workerGroup.shutdownGracefully()
    }
}
