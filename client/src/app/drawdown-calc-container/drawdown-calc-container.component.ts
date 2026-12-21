import {
  AfterViewInit,
  Component,
  ElementRef,
  OnDestroy,
  OnInit,
  Signal,
  viewChild,
  signal
} from '@angular/core';
import {fromEvent, merge, Subscription} from "rxjs";

@Component({
    selector: 'app-drawdown-calc-container',
    templateUrl: './drawdown-calc-container.component.html',
    styleUrls: ['./drawdown-calc-container.component.scss'],
})
export class DrawdownCalcContainerComponent implements OnInit, AfterViewInit, OnDestroy {
  dciframeEl: Signal<ElementRef<HTMLIFrameElement>> = viewChild.required('dciframe');
  dciframe = signal<HTMLIFrameElement | undefined>(undefined);

  height = signal<number>(0);
  iframeEventsHandle!: Subscription;

  constructor() {
  }

  ngOnInit(): void {
  }

  ngAfterViewInit(): void {
    this.dciframe.set(this.dciframeEl().nativeElement);
    this.height.set(window.outerHeight - 70);

    // Subscribe to mousemove, mousedown and keydown events on the drawdown calculator
    //  and dispatch them to this application to keep the idle timer from timeing out
    //  when there is user activity.
    if(this.dciframe())
      this.iframeEventsHandle =
        merge(fromEvent((<HTMLIFrameElement>this.dciframe()).contentWindow as Window, 'mousedown'),
          fromEvent((<HTMLIFrameElement>this.dciframe()).contentWindow as Window, 'mousemove'),
          fromEvent((<HTMLIFrameElement>this.dciframe()).contentWindow as Window, 'keydown')).subscribe(() => {
          window.dispatchEvent(new Event('mousemove'));
        });
  }

  ngOnDestroy(): void {
    this.iframeEventsHandle?.unsubscribe();
  }
}

