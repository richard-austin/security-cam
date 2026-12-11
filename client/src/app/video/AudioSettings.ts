export class AudioSettings {
  level: number;
  mute: boolean;
  audioBufferMaxSize: number;

  constructor(level: number, mute: boolean, audioLatencyLimiting: number) {
    this.level = level;
    this.mute = mute;
    this.audioBufferMaxSize = audioLatencyLimiting;
  }
}
