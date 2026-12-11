import {
  AfterViewInit,
  Component, input, InputSignal, OnInit,
  output,
  OutputEmitterRef,
  ChangeDetectionStrategy
} from '@angular/core';
import {MatCard} from "@angular/material/card";
import {MatSlider, MatSliderThumb} from "@angular/material/slider";
import {FormsModule} from "@angular/forms";
import {MatIcon} from "@angular/material/icon";
import {MatIconButton} from "@angular/material/button";
import {NgStyle} from "@angular/common";
import {MatTooltip} from "@angular/material/tooltip";
import {UtilsService} from "../../shared/utils.service";
import {MatFormField, MatLabel, MatOption, MatSelect, MatSelectChange} from "@angular/material/select";

@Component({
  selector: 'app-audio-control',
  imports: [
    MatCard,
    MatIcon,
    MatSlider,
    FormsModule,
    MatSliderThumb,
    MatIconButton,
    NgStyle,
    MatTooltip,
    MatSelect,
    MatOption,
    MatFormField,
    MatLabel
  ],
  templateUrl: './audio-control.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './audio-control.component.scss'
})
class AudioControlComponent implements OnInit, AfterViewInit {
  muteAudio: OutputEmitterRef<boolean> = output<boolean>()
  setLevel = output<number>();
  setAudioBufferSize: OutputEmitterRef<number> =output<number>();
  initialMuteState: InputSignal<boolean> = input<boolean>(false);
  initialLevel: InputSignal<number> = input.required<number>();
  maxAudioBufferSize: InputSignal<number | undefined> = input<number | undefined>(undefined);
  lastLevel!: number;

  mute!: boolean;
  level!: number;
  latencyLimit!: number;

  toggleMuteAudio() {
    this.mute = !this.mute;
    if (this.mute) {
      this.lastLevel = this.level;
      this.level = 0;
    } else
      this.level = this.lastLevel;
    this.muteAudio.emit(this.mute);
  }

  setVolume() {
    this.setLevel.emit(this.level);
  }

  zeroTo100(value: number) {
    return `${Math.round(value * 100)}`;
  }

  setLatencyLimiting(change: MatSelectChange<number>) {
    // @ts-ignore
    this.latencyLimit = change != null ? change.value : 5;
    this.setAudioBufferSize.emit(change?.value);
  }

  protected readonly UtilsService = UtilsService;

  ngOnInit(): void {
    this.mute = this.initialMuteState();
    this.lastLevel = this.initialLevel();
    this.level = this.mute ? 0 : this.lastLevel;
  }

  ngAfterViewInit() {
  }
}

export default AudioControlComponent
