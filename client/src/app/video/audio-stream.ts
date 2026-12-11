//
// Notes:-
// This is derived from the MediaStreamTrackGenerator polyfill used for browsers not supporting MediaStreamTrackGenerator.
// The polyfill as originally obtained doesn't work properly with audio as the AudioContext seems to default to sample rate
// 48000. This is fixed here by passing the correct sample rate to the AudioContext constructor. There is some audio latency drift
// which is fixed here by monitoring the arrays (queue) size using the BufferStats class and shifting out excess packets from the queue. As this is used on Chrome browsers now,
// the audioData format in the write function (from the decoder) must be checked as it is Int16 with G711 audio, and
// Float32 with AAC, and the correct array type must be set up. Additionally, a very large amount of attenuation is
// required (by setting the gain value) for Int16.

interface IBufferLatencyControl {
  bufferTooLarge(bufferSize: number): boolean;
  getWorkingBufferSize(): number;
  set maxBufferSize(value: number);
}

class MyUnderlyingSink implements UnderlyingSink {
  ac: AudioContext;
  emptyArrayMap!: Map<number, Int16Array<ArrayBuffer> | Float32Array<ArrayBuffer> | undefined>;
  node!: AudioWorkletNode;
  gainNode: GainNode;
  gainFactor: number = 0;
  gain: number = 1;
  muted: boolean = false;

  constructor(ac: AudioContext) {
    this.ac = ac;
    this.gainNode = ac.createGain();
    this.gainNode.connect(ac.destination);
  }

  async start() {
    this.emptyArrayMap = new Map();

    function worklet() {
      /* @ts-ignore */
      registerProcessor("audio-feeder", class Processor extends AudioWorkletProcessor {
        static get parameterDescriptors() {
          return [
            {
              name: "audioBufferMaxSize",
              defaultValue: true,
              automationRate: "k-rate",
            },
          ];
        }

        arrays: [number][] = [];
        array: number[] = [];
        arrayOffset = 0;
        emptyArray!: number[];
        audioBufferMaxSize: number;
        private latencyCorrectionOn = false;
        running = true;
        blc: IBufferLatencyControl;
        private readonly dumpEveryNthPacket = 10;  // When arrays.lengh > maxBufferSize, dump every dumpEveryNthPacket
        private packetDumpCount = 0;

        constructor() {
          super();
          /* BufferStats class must be declared here as it is instantiated in the AudioContext */
          this.blc = new class BufferLatencyControl implements IBufferLatencyControl {
            _maxBufferSize = 5;
            readonly workingBufferSize = 1;

            reset(): void {
              /* @ts-ignore */
              this.startTime = currentTime;
            }

            bufferTooLarge(bufferSize: number): boolean {
              const bufferTooLarge = bufferSize > this._maxBufferSize;
              if (bufferTooLarge)
                this.reset();
              return bufferTooLarge;
            }

            getWorkingBufferSize(): number {
              return this.workingBufferSize;
            }

            set maxBufferSize(value: number) {
              this._maxBufferSize = value;
            }
          }

          this.arrays = [];
          this.array = [];
          this.arrayOffset = 0;
          this.audioBufferMaxSize = 5;

          this.running = true;
          let lastAutoLatencyControl = this.audioBufferMaxSize;
          /* @ts-ignore */
          this.port.onmessage = ({data}) => {
            if (data?.type === 'shutdown') {
              this.running = false;
              console.log("running = false");
            } else {
              /*      console.log("Pushing, data length = "+data?.length); */
              this.arrays.push(data);
              if (this.audioBufferMaxSize !== lastAutoLatencyControl) {
                /* @ts-ignore */
                this.port.postMessage("Auto latency control set to "+this.audioBufferMaxSize !== 0 ? this.audioBufferMaxSize : "off");
                this.blc.maxBufferSize = this.audioBufferMaxSize;
             //   this.arrays = this.arrays.slice(this.arrays.length - 1);
              }
              lastAutoLatencyControl = this.audioBufferMaxSize;
              if (this.audioBufferMaxSize !== 0) {
                if (this.blc.bufferTooLarge(this.arrays.length) || this.latencyCorrectionOn) {
                  if (!this.latencyCorrectionOn)
                    /* @ts-ignore */
                    this.port.postMessage("Reducing audio packets queue from " + this.arrays.length + " to " + this.blc.getWorkingBufferSize());

                  this.latencyCorrectionOn = true;
                  if (this.arrays.length > this.blc.getWorkingBufferSize()) {
                    if (this.packetDumpCount === 0) {
                      this.arrays.shift();
                     // console.log("arrays.length reduced to " + this.arrays.length);
                    }
                    this.packetDumpCount = (this.packetDumpCount + 1) % this.dumpEveryNthPacket;
                  } else {
                    this.latencyCorrectionOn = false;
                    this.packetDumpCount = 0;
                  }
                }
              }
            }
          }
          this.emptyArray = [];
        }

        /* Audio worklet processor function */
        process(inputs: number[][][], outputs: number[][][], parameters: {[key: string]: any[]}) {
          this.audioBufferMaxSize = parameters["audioBufferMaxSize"][0];
          if (this.array.length === 0 && this.arrays.length === 0) {
            return true;
          }
          const theChannel = 0;
          const output = outputs[0];
          const outputChannel = output[theChannel];

          for (let i = 0; i < outputChannel.length; i++) {
            if (this.arrayOffset >= this.array.length) {
              this.array = this.arrays.shift() || this.emptyArray;
              this.arrayOffset = 0;
            }
            if (this.array.length > 0)
              outputChannel[i] = this.array[this.arrayOffset++];
          }
          return this.running;
        }
      });
    }

    await this.ac.audioWorklet.addModule(`data:text/javascript,(${worklet.toString()})()`);
    this.node = new AudioWorkletNode(this.ac, "audio-feeder");
    this.node.connect(this.gainNode);
  }

  // Give access to these variables inside the worklet definition
  setGainFactor = (gainFactor: number) => {
    this.gainFactor = gainFactor;
  }

  getGainFactor = () => {
    return this.gainFactor;
  };

  setGain = (gain: number) => {
    this.gainNode.gain.value = gain * this.gainFactor;
    if (this.muted)
      this.gainNode.gain.value = 0;
    this.gain = gain;
  }

  getGain = () => {
    return this.gain;
  }

  setMuting(muted: boolean) {
    if (muted)
      this.gainNode.gain.value = 0;
    else {
      this.gainNode.gain.value = this.gain * this.getGainFactor();
    }
    this.muted = muted;
  }

  write(audioData: AudioData) {
    const format = audioData.format;
    let array: Int16Array<ArrayBuffer> | Float32Array<ArrayBuffer> | undefined;

    /* Set up gain factor, for s16 format decoder output, it has to be attenuated by a huge factor!! */
    if (this.gainFactor === 0 && format !== null) {
      this.setGainFactor(format.includes('s16') ? 0.00005 : 1);
      this.setGain(this.getGain());  /* Set to the previously saved gain */
    }

    if (this.emptyArrayMap.get(audioData.numberOfFrames * audioData.numberOfChannels) !== undefined) {
      array = this.emptyArrayMap.get(audioData.numberOfFrames * audioData.numberOfChannels);
    } else if (format !== null) {
      array = format.includes("s16") ?
        new Int16Array(audioData.numberOfFrames * audioData.numberOfChannels)
        :
        new Float32Array(audioData.numberOfFrames * audioData.numberOfChannels);
      this.emptyArrayMap.set(audioData.numberOfFrames * audioData.numberOfChannels, array);
      console.info("New array of " + array.length + " created");
    }
    if (array)
      audioData.copyTo(array, {planeIndex: 0});
    this.node.port.postMessage(array);
    audioData.close();
  }
}

export class AudioStream {
  writableStream
  underlyingSink: MyUnderlyingSink;
  ac: AudioContext;

  constructor(sampleRate: number) {
    this.ac = new AudioContext({sampleRate: sampleRate, latencyHint: "interactive"});
    this.writableStream = new WritableStream(this.underlyingSink = new MyUnderlyingSink(this.ac));
  }

  getWriter(): WritableStreamDefaultWriter {
    return this.writableStream.getWriter();
  }

  setGain(gain: number) {
    this.underlyingSink.setGain(gain);
  }

  getGain() {
    return this.underlyingSink.getGain();
  }

  setMuting(muted: boolean) {
    this.underlyingSink.setMuting(muted);
  }

  isMuted() {
    return this.underlyingSink.muted;
  }

  setAudioBufferMaxSize(maxSize: number) {
    const node = this.underlyingSink?.node;
    const context = node?.context;
    if (node && context) {
      const param = node.parameters.get("audioBufferMaxSize");

      if(param)
        param.value = maxSize ? maxSize : 5;
    }
  }

  getMaxAudioBufferSize(): number {
    const node = this.underlyingSink?.node;
    if (node) {
      return node.parameters.get("audioBufferMaxSize")?.value || 5;
    }
    return 5;
  }

  async terminate() {
    const node = this.underlyingSink?.node;
    if (node) {
      node.port.postMessage({type: "shutdown"});
      node.disconnect();
      node.port.close();
      await this.ac.close();
      console.log("terminating");
    }
  }
}
