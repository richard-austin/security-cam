package com.securitycam.services

import com.fasterxml.jackson.databind.ObjectMapper
import com.securitycam.configuration.Config
import com.securitycam.controllers.Camera
import com.securitycam.controllers.Stream
import com.securitycam.mediaserverutils.AVData
import com.securitycam.recording.Recorder
import com.sun.net.httpserver.HttpExchange
import com.sun.net.httpserver.HttpHandler
import com.sun.net.httpserver.HttpServer
import org.bytedeco.ffmpeg.avcodec.AVPacket
import org.bytedeco.javacv.FFmpegFrameGrabber
import org.bytedeco.javacv.FFmpegFrameRecorder
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.stereotype.Service

import java.nio.file.Files
import java.nio.file.Path
import java.nio.file.Paths
import java.time.Instant
import java.time.temporal.ChronoUnit
import java.util.concurrent.ConcurrentHashMap

@Service
class RecorderFactory {
    LogService logService
    HttpServer server
    Map<String, Recorder> recorders
    Config config
    FileCleaner fileCleaner

    @Autowired
    RecorderFactory(Config config, LogService logService) {
        this.config = config
        this.logService = logService
        recorders = new ConcurrentHashMap<>()
        fileCleaner = new FileCleaner(logService)
        startHttpServer()
    }

    boolean addRecorder(String cameraName, Camera cam, Stream stream, AVData avData) {
        boolean retVal = false

        if (stream?.recording?.enabled && !recorders.keySet().contains(cameraName)) {
            recorders.put(cameraName, new Recorder(cam, stream, avData, config, logService))
            retVal = true
        }
        return retVal
    }

    void write(AVPacket pkt, String cameraName) {
        Recorder rec = recorders.get(cameraName)
        if (rec != null)
            rec.write(pkt, cameraName)
    }

    void startHttpServer() {
        HttpServer server = HttpServer.create(new InetSocketAddress(8086), 0)
        server.createContext("/", new MyHandler())
        server.setExecutor(null) // default executor
        server.start()
        logService.cam.info("Recording trigger Server running on port 8086")
    }

    void closeThisRecorder(String cameraName) {
        final recorder = recorders.get(cameraName)
        if(recorder != null) {
            recorder.destroy()
            recorders.remove(cameraName)
        }
    }

    class MyHandler implements HttpHandler {
        @Override
        void handle(HttpExchange exchange) throws IOException {
            InputStream is = exchange.getRequestBody()
            List<String> req = is.readLines()
            is.close()
            handleHttpRequest(req)
            String response = "OK"
            exchange.sendResponseHeaders(200, response.length())
            OutputStream os = exchange.getResponseBody()
            os.write(response.getBytes())
            os.close()
        }
    }

    boolean handleHttpRequest(List<String> reqList) {
        boolean isOk = true
        String request = reqList[0]
        ObjectMapper mapper = new ObjectMapper()
        if (request.length() > 0) {
            Map objReq = mapper.readValue(request, Map<String, String>.class)
            final String cameraName = objReq["camera_name"]
            Recorder recorder = cameraName != null ? recorders.get(cameraName) : null
            if (cameraName == null || recorder != null) {
                switch (objReq["command"]) {
                    case "start_recording":
                        recorder.start()
                        logService.cam.info("Start recording on " + cameraName)
                        break
                    case "stop_recording":
                        recorder.stop()
                        logService.cam.info("Stop recording on " + cameraName)
                        break
                    case "convert_motion_recording":
                        final String path = objReq["path"]
                        convertMotionRecordingToHls(path)
                        break
                    default:
                        isOk = false
                }
            }
        }

        return isOk
    }

    void startFromFtp(String cameraName) {
        if(recorders.containsKey(cameraName)) {
            Recorder recorder = recorders.get(cameraName)
            recorder.startFromFtp()
        } else {
            logService.cam.error("$cameraName is not in the recorders list")
        }
    }

    void convertMotionRecordingToHls(String pathStr) {
        try {
            // def fullPath = "/var/log/app/server.error.log"
            final Path path = Paths.get(pathStr)

            final String dir = path.parent.toString() // "/var/log/app" (or null if root/no dir)
            final String fileName = path.fileName.toString().replaceFirst(/\.[^\.]+$/, '')     // "server.error"
            final String hlsPath = Paths.get(dir, fileName + "_.m3u8")
            final String hls_fmp4_init_filename = Paths.get(fileName + "_.mp4")

            try (FFmpegFrameGrabber grabber = new FFmpegFrameGrabber(path.toString())) {
                grabber.start()

                try (FFmpegFrameRecorder recorder = new FFmpegFrameRecorder(
                        hlsPath,
                        grabber.getImageWidth(),
                        grabber.getImageHeight(),
                        grabber.getAudioChannels())) {

                    recorder.setVideoCodecName("copy")
                    recorder.setAudioCodecName("copy")
                    //-level 3.0 -start_number 0 -hls_time 10 -hls_list_size 0 -hls_segment_type fmp4 -hls_fmp4_init_filename ${basename}_.mp4
                    recorder.setOption("level", "3.0")
                    recorder.setOption("start_number", "0")
                    recorder.setOption("hls_time", "10")
                    recorder.setOption("hls_list_size", "0")
                    recorder.setOption("hls_segment_type", "fmp4")
                    recorder.setOption("hls_fmp4_init_filename", hls_fmp4_init_filename)
                    recorder.setFormat("hls")

                    // Pass the grabber's format context to copy stream headers properly
                    recorder.start(grabber.getFormatContext())

                    AVPacket packet
                    while ((packet = grabber.grabPacket()) != null) {
                        recorder.recordPacket(packet)
                    }
                }
            } catch (Exception ex) {
                logService.cam.error("${ex.getClass().getName()} in downloadRecording ${ex.getMessage()}")
            }

            // Remove the source .mp4 created by motion service
            new File(path.toString()).delete()
            fileCleaner.removeOldest(dir)
        } catch (Exception ex) {
            logService.cam.error("${ex.getClass().getName()} in convertMotionRecordingToHls: ${ex.getMessage()}")
        }
    }
}

class FileCleaner {
    LogService logService

    FileCleaner(LogService logService) {
        this.logService = logService
    }

    /**
     * removeOldest: Remove files older than 21 days from dir
     * @param dir : Directory to delete old files from.
     */
    void removeOldest(String dir) {
        Path directory = Paths.get(dir);
        Instant cutoff = Instant.now().minus(21, ChronoUnit.DAYS);

        try (java.util.stream.Stream<Path> files = Files.list(directory)) {
            files.filter(Files::isRegularFile) // Only target files, not folders
                    .filter(path -> isOlderThan(path, cutoff))
                    .forEach(file -> deleteFile(file));
        } catch (IOException e) {
            e.printStackTrace();
        }
    }

    private boolean isOlderThan(Path path, Instant cutoff) {
        try {
            return Files.getLastModifiedTime(path).toInstant().isBefore(cutoff);
        } catch (IOException e) {
            logService.cam.error("${e.getClass().getName()} in isOlderThan: ${e.getMessage()}: Could not read timestamp for: " + path)
            return false
        }
    }

    private void deleteFile(Path path) {
        try {
            Files.deleteIfExists(path)
            logService.cam.info("Deleted: " + path)
        } catch (IOException e) {
            logService.cam.error("${e.getClass().getName()} in deleteFile: Failed to delete: " + path + " -> " + e.getMessage())
        }
    }
}
