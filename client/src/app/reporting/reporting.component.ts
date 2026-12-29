import {Component, input, InputSignal, OnInit, ChangeDetectionStrategy, signal} from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { NgClass } from "@angular/common";
import {MatButton} from "@angular/material/button";

export enum styles {success, warning, danger}
@Component({
  selector: 'app-reporting',
  templateUrl: './reporting.component.html',
  styleUrls: ['./reporting.component.scss'],
  imports: [
    NgClass,
    MatButton
]
})
export class ReportingComponent implements OnInit {
  styles: typeof styles = styles;
  e = signal<HttpErrorResponse | undefined | null>(undefined);
  message = signal<string | undefined>(undefined);
  style = signal<styles>(styles.success);
  validationErrors!:string[];
  showMessageInError = signal<boolean>(true);
  showMessageFromMessage = signal<boolean>(false);
  embedded: InputSignal<boolean> = input<boolean>(false);
  isHTML = signal<boolean>(false);

  constructor() {
  }

  set errorMessage(e: HttpErrorResponse) {
    this.clearMessage();
    this.message.set(undefined);
    this.e.set(e);
    this.style.set(styles.danger);
    this.validationErrors = [];

    if (e.status === 400) {
      this.style.set(styles.warning);
      for (const key of Object.keys(e.error)) {
          this.validationErrors.push(key + ': ' + e.error[key]);
      }
    } else if (typeof (e.error) !== 'string') {
      this.showMessageInError.set(false);
      if(e.error !== undefined && e.error.text !== undefined) {
        let text: string = e.error.text;
        this.isHTML.set(text.startsWith("<!doctype html>"));
      }

      if (typeof (e.message) === 'string') {
          this.showMessageFromMessage.set(true);
        }
      }
  }

  set successMessage(success: string) {
    this.clearMessage();
    this.message.set(success);
    this.style.set(styles.success);
  }

  set warningMessage(warning: string) {
    this.clearMessage();
    this.message.set(warning);
    this.style.set(styles.warning);
  }

  dismiss() {
    this.clearMessage();
  }
  private clearMessage() {
    this.e.set(undefined);
    this.e.set(undefined);
    this.message.set(undefined);
    this.isHTML.set(false);
  }

  ngOnInit(): void {
  }
}
