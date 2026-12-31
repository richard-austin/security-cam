package com.securitycam.services

import com.securitycam.commands.DeleteRecordingCommand
import com.securitycam.commands.DownloadRecordingCommand
import com.securitycam.commands.GetMotionEventsCommand
import com.securitycam.configuration.Config
import com.securitycam.enums.PassFail
import com.securitycam.interfaceobjects.ObjectCommandResponse
import org.apache.commons.io.FilenameUtils
import org.bytedeco.ffmpeg.avcodec.AVPacket
import org.bytedeco.javacv.FFmpegFrameGrabber
import org.bytedeco.javacv.FFmpegFrameRecorder
import org.bytedeco.javacv.FFmpegLogCallback
import org.bytedeco.javacv.Frame
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.stereotype.Service

import java.nio.file.AccessDeniedException
import java.nio.file.Files
import java.nio.file.Path
import java.nio.file.Paths

import static java.lang.Thread.*

@Service
class MotionService {
    LogService logService
    UtilsService utilsService
    Config config

    @Autowired
    MotionService(LogService logService, UtilsService utilsService, Config config) {
        this.logService = logService
        this.utilsService = utilsService
        this.config = config
    }

    /**
     * Get the names of the motion event files
     * @param cameraName
     * @return
     */
    def getMotionEvents(GetMotionEventsCommand cmd) {
        ObjectCommandResponse result = new ObjectCommandResponse()

        try {
            def baseDir = config.getRecordingsHomeDirectory()

            // Determine whether to get motion events for the main recordings or the motion recordings.
            String location = cmd.stream.recording.location

            Path motionEventsDirectory = Paths.get(baseDir as String, location)
            File f = new File(motionEventsDirectory.toString())

            // Keep only the entries for the given cameraName, or return all if it's null
            result.responseObject = f.list(new FilenameFilter() {
                @Override
                boolean accept(File file, String s) {
                    return s.endsWith('.m3u8')
                }
            })

            if (result.responseObject == null) {
                result.status = PassFail.FAIL
                result.error = "Cannot access motion events"
                logService.cam.error("Error in getMotionEvents: " + result.error)
            }
        }
        catch (Exception ex) {
            logService.cam.error("Exception in getMotionEvents: " + ex.getMessage())
            result.status = PassFail.FAIL
            result.error = ex.getMessage()
        }

        return result
    }

    /**
     * downloadRecording: Convert the recording to a single .mp4 file and provide for download
     * @param cmd : manifest: The manifest file name.
     *             camera: The camera the recording is from
     * @return: Binary stream for the .mp4 file
     */
    ObjectCommandResponse downloadRecording(DownloadRecordingCommand cmd) {
        ObjectCommandResponse result = new ObjectCommandResponse()

        try {
            String fileBaseName = FilenameUtils.removeExtension(cmd.manifest)
            Path pathToHls = Paths.get(cmd.folder.toString(), cmd.manifest)
            Path pathToMp4 = Paths.get(cmd.folder.toString(), fileBaseName.substring(0, fileBaseName.length() - 1) + ".mp4")

            FFmpegLogCallback.set()
            def conversionThread = Thread.start(() -> {
                try (FFmpegFrameGrabber grabber = new FFmpegFrameGrabber(pathToHls.toString())) {
                    grabber.start()

                    try (FFmpegFrameRecorder recorder = new FFmpegFrameRecorder(
                            pathToMp4.toString(),
                            grabber.getImageWidth(),
                            grabber.getImageHeight(),
                            grabber.getAudioChannels())) {

                        recorder.setVideoCodecName("copy")
                        recorder.setAudioCodecName("copy")
                        recorder.setFormat("mp4")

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
            })

            conversionThread.join()

            File mp4File = new File(pathToMp4.toString())
            if (!mp4File.exists()) {
                result.status = PassFail.FAIL
                result.error = "Could not create file ${fileBaseName}.mp4 for download"
            } else {
                result.responseObject = mp4File
            }
        } catch (Exception ex) {
            logService.cam.error("Exception in downloadRecording: " + ex.getCause() + ' ' + ex.getMessage())
            result.status = PassFail.FAIL
            result.error = ex.getMessage()
        }
        return result
    }

   /**
     * deleteRecording: Delete all the files in the set for a recording
     * @param cmd : camera: The camera which the recording to be deleted is from
     *             fileName: The name of one of the files in the recording
     * @return
     */
    ObjectCommandResponse deleteRecording(DeleteRecordingCommand cmd) {
        ObjectCommandResponse result = new ObjectCommandResponse()
        try {
            File[] files = cmd.folder.listFiles(new FilenameFilter() {
                @Override
                boolean accept(File file, String name) {
                    return name.matches('.+' + cmd.epoch + '.+')
                }
            })

            for (File file : files)
                Files.delete(file.toPath())
        }
        catch (AccessDeniedException ex) {
            logService.cam.error("Access denied exception in getMotionEvents: " + ex.getMessage())
            result.status = PassFail.FAIL
            result.error = "Cannot delete " + ex.getMessage() + ", access denied"
        }
        catch (Exception ex) {
            logService.cam.error("Exception in getMotionEvents: " + ex.getCause() + ' ' + ex.getMessage())
            result.status = PassFail.FAIL
            result.error = ex.getMessage()
        }

        return result
    }


}
