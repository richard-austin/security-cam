/// <reference lib="webworker" />

import {timer} from "rxjs";
import {VideoFeeder} from "src/app/video/video-feeder";

let audioFeeder: AudioWorker;
let writer: WritableStreamDefaultWriter<AudioData>;

addEventListener('message', ({data}) => {
  if (data.url) {
    // @ts-ignore
    if (typeof AudioDecoder !== 'undefined') {
      const url: string = data.url;
      audioFeeder = new AudioWorker(url, data.certHashBase64);
      if(url.startsWith("http")) // Or https
        audioFeeder.setUpWebTransportConnection().then();
      else
        audioFeeder.setUpWSConnection();
    } else {
      let sub = timer(1000).subscribe(() => {
        sub.unsubscribe();
        postMessage({warningMessage: "AudioDecoder is not supported on this browser"})
      });
    }
  } else if (data.close && audioFeeder)
    audioFeeder.close();
  else {
    writer = data.getWriter();
  }
});

class AudioWorker {
// @ts-ignore
  private audioDecoder = new AudioDecoder({
    // @ts-ignore
    output: async (frame: AudioData) => {
      await writer.write(frame);
      await writer.ready;
      frame.close();
    },
    error: (e: DOMException) => {
      console.warn("Audio decoder: " + e.message);
    },
  });

  private readonly config = {
    numberOfChannels: 1,
    sampleRate: 48000,  // Firefox hard codes to 48000
    codec: 'alaw',
  };

  private readonly url!: string;
  private timeout!: NodeJS.Timeout;
  private ws!: WebSocket;
  private webTransport!: WebTransport;
  private noRestart: boolean = false;
  private started = false;
  private readonly certHashBase64: string;

  constructor(url: string, certHashBase64: string) {
    this.certHashBase64 = certHashBase64;
    this.url = url;
  }

  setUpWSConnection() {
    this.ws = new WebSocket(this.url);
    this.ws.binaryType = 'arraybuffer';

    this.ws.onerror = (ev) => {
      postMessage({warningMessage: "An error occurred with the audio feeder websocket connection"})
    }

    this.ws.onclose = (ev) => {
      if (this.noRestart)
        postMessage({closed: true})
      console.warn("The audio feed websocket was closed: " + ev.reason);
      // clearTimeout(this.timeout);
    }

    this.timeout = setTimeout(() => {
      this.timedOut();
    }, 6000);

    this.ws.onmessage = async (event: MessageEvent) => {
      if (!this.started) {
        this.setUpDecoder(event.data);
      } else {
        // @ts-ignore
        const eac = new EncodedAudioChunk({
          type: 'key',
          timestamp: (performance.now()) * 1000,
          duration: 1,
          data: event.data,
        });
        this.audioDecoder.decode(eac)
      }
      this.resetTimeout();
    };
  }

  async setUpWebTransportConnection() {
    const options: WebTransportOptions = {};
    console.log("certHashBase64: "+this.certHashBase64);
    if (this.certHashBase64 !== "") {
      const binaryHash = Uint8Array.from(atob(this.certHashBase64), (c) => c.charCodeAt(0));
      options.serverCertificateHashes = [{algorithm: 'sha-256', value: binaryHash}];
    }

    this.webTransport = new WebTransport(this.url, options);
    await this.webTransport.ready;

    const reader = this.webTransport.datagrams.readable.getReader();

    try {
      while (true) {
        const {value, done} = await reader.read();
        if (done) break;
        if (!this.started) {
          this.setUpDecoder(value);
        } else {
          // @ts-ignore
          const eac = new EncodedAudioChunk({
            type: 'key',
            timestamp: (performance.now()) * 1000,
            duration: 1,
            data: value,
          });
          this.audioDecoder.decode(eac)
        }
      }
    } finally {
      reader.releaseLock();
    }
  }

  setUpDecoder(packet: any) {
    let array = new Uint8Array(packet);
    if (array[0] === 9) {
      let decoded_arr = array.slice(1);
      let audioInfo = JSON.parse(VideoFeeder.Utf8ArrayToStr(decoded_arr));
      this.config.codec = audioInfo.codec_name == "aac" ? "mp4a.40.2" : "alaw";
      this.config.sampleRate = parseInt(audioInfo.sample_rate);
      this.audioDecoder.configure(this.config);
      console.log('first audio packet with codec data: ' + this.config.codec+" sample rate: "+this.config.sampleRate);
      this.started = true;
    } else
      console.error("No audio codec was found")
  }
  resetTimeout = () => {
    clearTimeout(this.timeout);
    this.timeout = setTimeout(() => {
      this.timedOut();
    }, 3000)
  }

  timedOut() {
    console.error("Audio feed from websocket has stopped...");
    if (this.ws)
      this.ws.close();
    if (this.audioDecoder)
      this.audioDecoder.close();
  }

  close() {
    this.noRestart = true;
    if (this.audioDecoder)
      this.audioDecoder.close();
    if (this.ws)
      this.ws.close();
    if(this.webTransport)
      this.webTransport.close();
  }
}
