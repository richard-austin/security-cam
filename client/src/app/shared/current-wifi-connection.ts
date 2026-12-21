import {signal} from "@angular/core";

export class CurrentWifiConnection {
  accessPoint = signal<string>('');
  lines = signal<string[]>([]);
}
