import {UniStreamWebTransportClient} from "src/app/video/BinaryWebTransportClient";
import {Utf8ArrayToStr} from "src/app/shared/utf8-array-to-str";

export class VideoFeeder {
  private decoder!: VideoDecoder;
  private firstKeyFrameReceived: boolean = false;
  private timeout!: NodeJS.Timeout;
  private readonly url!: string;
  private readonly h264HardwareDecoding!: boolean;
  private ws!: WebSocket;
  private noRestart: boolean = false;
  private isHEVC: boolean = false;
  private fourByteStart = true;
  hardwareAcceleration: HardwareAcceleration = "no-preference";
  private started = false;
  private codec = ""; // https://wiki.whatwg.org/wiki/Video_type_parameters
  private readonly certBase64: string;
  private videoWriter: WritableStreamDefaultWriter<VideoFrame>;

  constructor(url: string, h264HardwareDecoding: string, certBase64: string, videoWriter: WritableStreamDefaultWriter<VideoFrame>) {
    this.videoWriter = videoWriter;
    this.certBase64 = certBase64;
    this.h264HardwareDecoding = h264HardwareDecoding === "true";
    this.url = url;
  }

  readonly hevcStart: Uint8Array = new Uint8Array([0x00, 0x00, 0x01]);
  readonly generalStart: Uint8Array = new Uint8Array([0x00, 0x00, 0x00, 0x01]);

  isStartFrame(buffer: Uint8Array): boolean {
    let startFrame: boolean = this.generalStart.every((value, index) => value === buffer[index]);
    if (startFrame)
      this.fourByteStart = true;
    if (!startFrame) {// Not h264, try hevc
      startFrame = this.hevcStart.every((value, index) => value === buffer[index]);
      if (startFrame)
        this.fourByteStart = false;
    }
    const h264Decoding = this.h264HardwareDecoding ? "no-preference" : "prefer-software";
    // Use software decoding for H264 as hardware decoding in Windows and VAAPI on Linux add noticeable latency
    this.hardwareAcceleration = this.isHEVC ? "no-preference" : h264Decoding;
    return startFrame;
  }

  /**
   * Detects H.264 and HEVC keyframes across all profiles by inspecting the NAL unit type.
   * Requires `this.fourByteStart` to be set via `isStartFrame` first.
   */
  isKeyFrame(buffer: Uint8Array): boolean {
    const offset = this.fourByteStart ? 4 : 3;
    if (buffer.length <= offset) return false;

    const nalHeader = buffer[offset];

    if (this.isHEVC) {
      const nalType = (nalHeader >> 1) & 0x3f;
      // 19: IDR_W_RADL, 20: IDR_N_LP, 21: CRA_NUT, 32: VPS, 33: SPS
      return (
        nalType === 19 ||
        nalType === 20 ||
        nalType === 21 ||
        nalType === 32 ||
        nalType === 33
      );
    } else {
      const nalType = nalHeader & 0x1f;
      // 5: IDR slice (keyframe), 7: SPS (always precedes keyframes in Annex B streams)
      return nalType === 5 || nalType === 7;
    }
  }

  close() {
    this.noRestart = true;
    if (this.decoder)
      this.decoder.close()
    if (this.ws)
      this.ws.close()
  }

  async processChunk(value: Uint8Array): Promise<void> {
    this.resetTimeout();
    const isStartFrame = this.isStartFrame(value);
    const isKeyFrame = isStartFrame ? this.isKeyFrame(value) : false;

    if (isKeyFrame) {
      this.firstKeyFrameReceived = true;
    }

    if (this.firstKeyFrameReceived) {
      if (isStartFrame) {
        await this.processMessage(value, isKeyFrame);
      } else {
        console.error("Video processing: malformed message received");
      }
    }
  }

  onStreamMessage = async (data: Uint8Array) => {
    if (!this.started) {
      let array = data;
      if (array[0] === 9) {
        let decoded_arr = array.slice(1);
        this.codec = Utf8ArrayToStr(decoded_arr);
        this.isHEVC = this.codec.includes("hvc1")
        console.log('first video packet with codec data: ' + this.codec);
        this.started = true;
      } else
        console.error("No video codec was found")
    } else {
      await this.processChunk(data);
    }
  }

  webTransportClient!: UniStreamWebTransportClient

  processMessage = async (data: Uint8Array, isKeyFrame: boolean): Promise<void> => {
    if (this.decoder.state !== "configured") {
      const config = {
        codec: this.codec,
        optimizeForLatency: true,
        hardwareAcceleration: this.hardwareAcceleration,
      };
      this.configSupported = await VideoDecoder.isConfigSupported(config);
      if (this.configSupported.supported) {
        this.decoder.configure(config);
      } else {
        this.ws.close(4000, "Codec not supported");
        postMessage({warningMessage: "The codec string " + this.codec + " is not supported on this browser"});
      }
    }

    if (this.configSupported.supported) {
      const chunk = new EncodedVideoChunk({
        timestamp: performance.now() * 1000,
        duration: 0,
        type: isKeyFrame ? "key" : "delta",
        data: data,
      });
      this.decoder.decode(chunk);
    }
  };

  setupDecoder(): void {
    this.firstKeyFrameReceived = false;
    this.decoder = new VideoDecoder({
      output: async (frame) => {
        await this.videoWriter.write(frame);
        await this.videoWriter.ready;
        postMessage({heartbeat: true});
        frame.close();
      },
      error: (e) => {
        console.warn("Video decoder:" + e.message);
        this.setupDecoder();
      },
    });
  }

  configSupported!: VideoDecoderSupport;

  setUpWebsocketConnection() {
    this.isHEVC = false;
    this.ws = new WebSocket(this.url);
    this.ws.binaryType = 'arraybuffer';
    this.ws.onmessage = async (event: MessageEvent) => {
      await this.onStreamMessage(new Uint8Array(event.data));
    };

    this.ws.onerror = (ev) => {
      postMessage({warningMessage: "An error occurred with the video feeder websocket connection"});
    }

    this.ws.onclose = (ev) => {
      if (this.noRestart) {
        postMessage({closed: true})
        this.decoder.close();
      }
      console.warn("The video feed websocket was closed: " + ev.reason)
    }

    this.timeout = setTimeout(() => {
      this.timedOut();
    }, 6000)

  }

  setUpWebTransportConnection() {
    this.webTransportClient = new UniStreamWebTransportClient(this.url, this.onStreamMessage)
    if (this.certBase64 === "")
      this.webTransportClient.connect().then(() => {
        console.log("Connected");
      });
    else
      this.webTransportClient.connect(this.certBase64).then(() => {
        console.log("Connected");
      });
  }

  resetTimeout() {
    clearTimeout(this.timeout);
    this.timeout = setTimeout(() => {
      this.timedOut();
    }, 1000)
  }

  timedOut() {
    if (this.configSupported && this.configSupported.supported) {
      console.error("Video feed from websocket has stopped ...");
      if (this.ws)
        this.ws.close();
      if (this.decoder)
        this.decoder.close()
    }
  }
}
