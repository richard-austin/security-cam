import {
  AfterViewChecked,
  Component,
  ElementRef,
  inject,
  OnInit,
  Signal,
  viewChild,
  ChangeDetectionStrategy
} from '@angular/core';
import {ReportingComponent} from '../reporting/reporting.component';
import {timer} from 'rxjs';
import {Subscription} from 'rxjs';
import {OnDestroy} from '@angular/core';
import {WifiDetails} from '../shared/wifi-details';
import {WifiUtilsService} from '../shared/wifi-utils.service';
import {UtilsService} from "../shared/utils.service";
import {SharedModule} from "../shared/shared.module";
import {SharedAngularMaterialModule} from "../shared/shared-angular-material/shared-angular-material.module";

@Component({
  selector: 'app-get-local-wifi-details',
  templateUrl: './get-local-wifi-details.component.html',
  styleUrls: ['./get-local-wifi-details.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [SharedModule, SharedAngularMaterialModule]
})
export class GetLocalWifiDetailsComponent implements OnInit, AfterViewChecked, OnDestroy {
  reporting: Signal<ReportingComponent> = viewChild.required(ReportingComponent);
  scrollableContent: Signal<ElementRef<HTMLElement>> = viewChild.required('scrollable_content');
  private wifiUtilsService: WifiUtilsService = inject(WifiUtilsService);
  private utils: UtilsService = inject(UtilsService);

  wifiDetails!: WifiDetails[];
  displayedColumns: string[] = ["InUse", "Ssid", "Rate", "Signal", "Channel", "Security", "Mode", "Bssid"];
  subscription!: Subscription;
  private wifiEnabled: boolean = true;
  loading: boolean = false;

  constructor() {
  }

  getLocalWifiDetails(): void {
    this.loading = true;
    this.wifiUtilsService.getLocalWifiDetails().subscribe({
      next: (result) => {
        this.wifiDetails = result;
        this.wifiDetails = this.wifiDetails.sort((dets1, dets2) => {
          this.loading = false;
          return dets1.in_use ? -1 : parseInt(dets1.signal) < parseInt(dets2.signal) ? 1 : -1;
        })
      },
      error: reason => {
        this.loading = false;
        this.reporting().errorMessage = reason;
      }
    });
  }

  setScrollWindow() {
    const sc = this.scrollableContent()?.nativeElement;
    this.utils.setScrollableContentStyle(sc, true);
  }


  ngOnInit(): void {
    this.wifiUtilsService.checkWifiStatus().subscribe({
      next: (result) => {
        this.wifiEnabled = result.status === 'on';
        if (this.wifiEnabled)
          this.subscription = timer(0, 10000).subscribe(() => this.getLocalWifiDetails());
        else
          this.reporting().warningMessage = "Wi-Fi is disabled. You should go to Wi-Fi Admin->Wi-Fi Settings to enable it."
      },
      error: reason => {
        this.reporting().errorMessage = reason;
      }
    });
  }

  ngAfterViewChecked(): void {
    this.setScrollWindow();
  }

  ngOnDestroy(): void {
    if (this.subscription !== undefined)
      this.subscription.unsubscribe();
  }
}
