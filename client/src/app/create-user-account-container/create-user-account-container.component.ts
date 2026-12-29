import {
  AfterViewInit,
  Component,
  ElementRef,
  OnDestroy,
  OnInit, Signal,
  viewChild,
  signal
} from '@angular/core';
import {fromEvent, merge, Subscription} from 'rxjs';

@Component({
    selector: 'app-create-user-account-container',
    templateUrl: './create-user-account-container.component.html',
    styleUrls: ['./create-user-account-container.component.scss'],
})
export class CreateUserAccountContainerComponent implements OnInit, AfterViewInit, OnDestroy {
  cuaframeEl: Signal<ElementRef<HTMLIFrameElement>> = viewChild.required('cuaframe');
  cuaframe = signal<HTMLIFrameElement | undefined>(undefined);

  height = signal<number>(0);
  iframeEventsHandle!: Subscription;

  constructor() { }

  ngOnInit(): void {
  }

  ngAfterViewInit(): void {
    this.cuaframe.set(this.cuaframeEl().nativeElement);
    this.height.set(window.outerHeight - 70);

    // Subscribe to mousemove, mousedown and keydown events on the create user account iframe
    //  and dispatch them to this application to keep the idle timer from timeing out
    //  when there is user activity.
    if(this.cuaframe() !== undefined)
      this.iframeEventsHandle =
        merge(fromEvent((<HTMLIFrameElement>this.cuaframe()).contentWindow as Window, 'mousedown'),
          fromEvent((<HTMLIFrameElement>this.cuaframe()).contentWindow as Window, 'mousemove'),
          fromEvent((<HTMLIFrameElement>this.cuaframe()).contentWindow as Window, 'keydown')).subscribe(() => {
          window.dispatchEvent(new Event('mousemove'));
        });
  }
  ngOnDestroy(): void {
    this.iframeEventsHandle.unsubscribe();
  }
}
