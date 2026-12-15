import Hls from "hls.js";
import {Camera, Stream} from "../cameras/Camera";
import {Subscription, timer} from "rxjs";
import {ReportingComponent} from "../reporting/reporting.component";
import NavComponent from "../nav/nav.component";
import {AudioStream} from "./audio-stream";
import {initMSTG} from "./media-stream-track-generator";
import {Signal} from "@angular/core";

// MediaStreamTrackGenerator not in lib.dom.d.ts
declare let MediaStreamTrackGenerator: any

initMSTG();  // Set up MediaStreamTrackGenerator for platforms which don't support it

class MediaFeeder {
  isLive!: boolean;
  cam!: Camera;
  stream!: Stream;
  video!: HTMLMediaElement;
  reporting!: ReportingComponent;
  hls: any = null;
  recording: boolean = false;
  manifest: string = '';
  recordingUri: string = '';
  videoWorker!: Worker;
  audioWorker!: Worker;
  // @ts-ignore
  audioStream: AudioStream | undefined;
  muted: boolean = false;
  private audioBufferMaxSize: number = 0;
  volume: number = 0.4;
  isStalled: boolean = false;
  protected _noAudio: boolean = false;
  audioLatencyOverrun: boolean = false;
  private useWebTransport: boolean = true;
  webTransportAccessToken: Signal<string> | null = null;

  constructor() {
  }

  init(isLive: boolean, video: HTMLMediaElement, useWebTransport: boolean, reporting: ReportingComponent) {
    this.isLive = isLive;
    this.video = video;
    this.useWebTransport = useWebTransport;
    this.video.autoplay = true;
    this.video.controls = !isLive;
    this.reporting = reporting;
  }

  /**
   * setSource: Set up to play the given manifest file and display the camera details
   * @param cam
   * @param stream
   * @param webTransportAccessToken
   * @param manifest
   */
  setSource(cam: Camera, stream: Stream, webTransportAccessToken: Signal<string>, manifest: string = ''): void {
    this.webTransportAccessToken = webTransportAccessToken;
    this.cam = cam;
    this.stream = stream;
    this.recording = manifest !== '';
    this.recordingUri = stream.recording.uri;

    if (this.recordingUri[this.recordingUri.length - 1] !== '/') {
      this.recordingUri += '/';
    }

    this.recordingUri += manifest;
    this.manifest = manifest;   // Save the manifest file name so it can be returned by getManifest
    this.startVideo(webTransportAccessToken);
  }

  /**
   * startVideo: Start the video (assumes appropriate uri and camera is set up).
   * @private
   */
  public startVideo(webTransportAccessToken: Signal<string>): void {
    if (!this.isLive) {
      if (this.cam !== undefined) {
        if (Hls.isSupported()) {
          this.hls = new Hls();
          this.hls.loadSource(this.recording ? this.recordingUri : this.stream.uri);
          this.hls.attachMedia(this.video);
        } else if (this.video.canPlayType('application/vnd.apple.mpegurl')) {
          this.video.src = this.stream.uri;
        }
      }
    } else {
      this.resetTimout();
      let getUrl = window.location;
      let url = this.stream.uri;

      if (!this.useWebTransport) {
        url = getUrl.protocol === 'https:'
          ?  // Production mode
          url = 'wss://' + getUrl.hostname + url
          :  // Dev mode)
          url = 'ws://' + getUrl.hostname + ':8080' + url;
      } else {
        if (!this.stream.uri.startsWith("https")) {
          url = 'https://' + getUrl.hostname + ':8089' + url;
        }
      }

      const videoTrack = new MediaStreamTrackGenerator({kind: 'video'});
      const videoWriteable: WritableStream = videoTrack.writable;
      let audio_sample_rate = parseInt(this.stream.audio_sample_rate);
      if (audio_sample_rate < 1000)
        audio_sample_rate *= 1000;
      this.audioStream = this.stream.audio ? new AudioStream(audio_sample_rate) : undefined;

      if (this.audioStream) {
        // If selecting a cam immediately after another, keep the gain and muting status from before
        this.audioStream.setMuting(this.muted);
        this.audioStream.setGain(this.volume);
        this.audioStream.setAudioBufferMaxSize(this.audioBufferMaxSize);
      }

      const audioWriter: WritableStreamDefaultWriter | undefined = this.audioStream?.getWriter();

      this.video.srcObject = new MediaStream([videoTrack]);
      this.video.onloadedmetadata = () => {
        this.video.play().then();
        // @ts-ignore
        if(this.audioStream?.underlyingSink?.node?.port) {
          // @ts-ignore
          this.audioStream.underlyingSink.node.port.onmessage = ({data}) => {
            this.audioLatencyOverrun = true;
            const sub = timer(4000).subscribe(() => {
              sub.unsubscribe();
              this.audioLatencyOverrun = false;
            });
            console.log("LatencyChasingEvent: " + data);
          };
          this.audioStream.setAudioBufferMaxSize(this.audioBufferMaxSize);
        }
      }
      this.video.preload = "none";

      if (typeof Worker !== 'undefined') {
        // Create a new video feeder web worker
        this.videoWorker = new Worker(new URL(/* webpackChunkName: "video-feeder" */'./video-feeder.worker', import.meta.url));
        this.videoWorker.postMessage(videoWriteable, [videoWriteable]);
        this.videoWorker.onmessage = async ({data}) => {
          if (data.heartbeat) {
            // Heartbeats indicate the data is still being written to the video track
            this.resetTimout();
          } else if (data.closed) {
            console.log("Connection was closed, terminating the video worker");
            this.videoWorker.terminate();
          } else if (data.warningMessage) {
            this.reporting.warningMessage = data.warningMessage;
            this.stop();
          } else {
            this.reporting.warningMessage = "Received an unknown message from the video worker " + data;
          }
        };
        const accessToken = '&' + webTransportAccessToken();
        const h264HwDecode = NavComponent.getCookie("hardwareDecoding");  // Get H264 hardware decoding user preference
        console.log("video url: " + url + " accessToken: " + accessToken);
        this.videoWorker.postMessage({url: url + accessToken, h264HardwareDecoding: h264HwDecode, certBase64: NavComponent.getCookie("certBase64")})
        if (this.stream.audio) {
          // Create a new audio feeder web worker
          this.audioWorker = new Worker(new URL(/* webpackChunkName: "audio-feeder" */ './audio-feeder.worker', import.meta.url));
          this.audioWorker.postMessage({url: url + 'a' + accessToken, certHashBase64: NavComponent.getCookie("certBase64")})
          this.video.onplaying = () => {
            this.audioWorker.onmessage = async ({data}) => {
              if (!data.warningMessage && !data.closed) {
                if (!this.video.paused && audioWriter) {
                  await audioWriter.write(data);  // Write the decoded audio data to the audio worklet
                  await audioWriter.ready;
                }
              } else if (data.closed) {
                console.log("Terminating the audio worker");
                this.audioWorker.terminate();
              } else if (!data.warningMessage) {
                this.reporting.warningMessage = data.warningMessage;
              }
            }
          }
        }
      } else {
        this.reporting.warningMessage = "Web workers are not supported in this environment";
      }
    }
  }

  timerHandle: any = undefined;
  messageCount = 0;

  resetTimout() {
    if (this.timerHandle !== undefined) {
      clearTimeout(this.timerHandle);
    }
    // Receive 10 messages through websocket before resetting the stalled flag
    if (this.messageCount > 10)
      this.isStalled = false;
    else
      ++this.messageCount;
    this.timerHandle = setTimeout(() => {
      this.isStalled = true;
      this.messageCount = 0;
      this.audioWorker?.terminate();
      this.videoWorker?.terminate();
      this.stop();
      if (this.webTransportAccessToken !== null)
        this.startVideo(this.webTransportAccessToken)
    }, 2000)
  }

  streamTestInterval!: Subscription;

  stop(): void {
    this.streamTestInterval?.unsubscribe();  // Stop the stream test interval, or it will be restarted after
    // we exit the video component
    if (!this.isLive && this.hls !== null) {
      this.video.pause();
      this.hls.stopLoad();
      this.hls.detachMedia();
      this.hls.destroy();
      this.hls = null;
    } else if (this.isLive) {
      if (this.timerHandle !== undefined) {
        clearTimeout(this.timerHandle);
      }
      this.videoWorker?.postMessage({close: true})
      this.videoWorker?.terminate();
      this.audioWorker?.postMessage({close: true})
      this.audioWorker?.terminate();
      this.audioStream?.terminate();
      this.video.pause();
    }
  }

  /**
   * setAutoLatencyControl: Enable/disable auto audio latency limiting on live streams
   * @param audioBufferMaxSize
   */
  setAutoLatencyControl(audioBufferMaxSize: number) {
    this.audioStream?.setAudioBufferMaxSize(audioBufferMaxSize);
    this.audioBufferMaxSize = audioBufferMaxSize;
  }

  getMaxAudioBufferSize() {
    return this.audioStream?.getMaxAudioBufferSize()||0;
  }

  set gain(volume: number) {
    this.audioStream?.setGain(volume);
    this.volume = volume;
  }

  get gain(): number {
    const gain= this.audioStream?.getGain();
    return gain ? gain : 0;
  }

  mute(muted: boolean = true) {
    this.audioStream?.setMuting(muted);
    this.muted = muted;
  }

  get isMuted() {
    return this.audioStream?.isMuted()||false;
  }

  get hasCam(): boolean {
    return this.cam !== null && this.cam !== undefined;
  }

  get hasStream(): boolean {
    return this.stream !== null && this.stream !== undefined;
  }

  get backchannelAudioSupported(): boolean {
    return this.hasCam && this.cam.backchannelAudioSupported;
  }

  get camName(): string {
    return this.hasCam ? this.cam.name : 'NO CAMERA!!';
  }

  get streamDescr(): string {
    return this.hasStream ? this.stream.descr : "NO STREAM!!";
  }

  get camera(): Camera {
    return this.cam;
  }

  get noAudio(): boolean {
    return this._noAudio;
  }
}

export default MediaFeeder
