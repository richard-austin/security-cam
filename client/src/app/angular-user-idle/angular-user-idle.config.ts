import {signal, WritableSignal} from "@angular/core";

export class UserIdleConfig {
  /**
   * Idle value in seconds.
   */
  idle: WritableSignal<number> = signal(600);
  /**
   * Timeout value in seconds.
   */
  timeout: WritableSignal<number> = signal(60);
  /**
   * Ping value in seconds.
   */
  ping?: number;
  /**
   * IdleSensitivity time that activity must remain below the idle detection threshold before
   * idle buffer timer count user's activity actions, in seconds.
   */
  idleSensitivity?: number;
}
