import {
  AfterViewInit,
  ChangeDetectorRef,
  Component,
  ElementRef,
  OnDestroy,
  OnInit, Signal,
  viewChild,
  ViewChild,
  ChangeDetectionStrategy
} from '@angular/core';
import {fromEvent, merge, Subscription} from 'rxjs';

@Component({
    selector: 'app-create-user-account-container',
    templateUrl: './create-user-account-container.component.html',
    changeDetection: ChangeDetectionStrategy.Eager,
    styleUrls: ['./create-user-account-container.component.scss'],
})
export class CreateUserAccountContainerComponent implements OnInit, AfterViewInit, OnDestroy {
  cuaframeEl: Signal<ElementRef<HTMLIFrameElement>> = viewChild.required('cuaframe');
  cuaframe!: HTMLIFrameElement;

  height!: number;
  iframeEventsHandle!: Subscription;

  constructor(private cd: ChangeDetectorRef) { }


  ngOnInit(): void {
  }

  ngAfterViewInit(): void {
    this.cuaframe = this.cuaframeEl().nativeElement;
    this.height = window.outerHeight - 70;

    // Subscribe to mousemove, mousedown and keydown events on the create user account iframe
    //  and dispatch them to this application to keep the idle timer from timeing out
    //  when there is user activity.
    this.iframeEventsHandle =
      merge(fromEvent(this.cuaframe.contentWindow as Window, 'mousedown'),
        fromEvent(this.cuaframe.contentWindow as Window, 'mousemove'),
        fromEvent(this.cuaframe.contentWindow as Window, 'keydown')).subscribe(() => {
        window.dispatchEvent(new Event('mousemove'));
      });
    this.cd.detectChanges();
  }
  ngOnDestroy(): void {
    this.iframeEventsHandle.unsubscribe();
  }
}
