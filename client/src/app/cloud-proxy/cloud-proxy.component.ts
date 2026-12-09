import {Component, OnDestroy, OnInit, Signal, viewChild, ChangeDetectionStrategy} from '@angular/core';
import {CloudProxyService, IsMQConnected} from './cloud-proxy.service';
import {ReportingComponent} from '../reporting/reporting.component';
import {UtilsService} from '../shared/utils.service';
import {Client, IMessage, StompSubscription} from "@stomp/stompjs";
import { HttpErrorResponse } from "@angular/common/http";
import {MatCheckboxChange} from "@angular/material/checkbox";
import {SharedModule} from "../shared/shared.module";
import {SharedAngularMaterialModule} from "../shared/shared-angular-material/shared-angular-material.module";

@Component({
    selector: 'app-cloud-proxy',
    templateUrl: './cloud-proxy.component.html',
    styleUrls: ['./cloud-proxy.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    imports: [SharedModule, SharedAngularMaterialModule]
})
export class CloudProxyComponent implements OnInit, OnDestroy {
  cps: boolean = true;
  cbEnabled: boolean = true;
  isGuest: boolean = true;
  client!: Client;
  reporting: Signal<ReportingComponent> = viewChild.required(ReportingComponent);
  private nvrloginstatusSubscription!: StompSubscription;

  constructor(private cpService: CloudProxyService, private utils: UtilsService) {
    cpService.getStatus().subscribe({
      next: (status: boolean) => {
        this.cps = status;
        this.utils.cloudProxyRunning = status;
      },
      error: reason => {
        this.reporting().errorMessage = reason;
      }
    });
  }

  stop(): void {
    this.cbEnabled = false;
    this.cpService.stop().subscribe({
      complete: () => {
        this.cps = this.utils.cloudProxyRunning = false;
        this.cbEnabled = true;
      },
      error: (reason) => {
        this.reporting().errorMessage = reason;
        this.cbEnabled = true;
      }
    });
  }

  start(): void {
    this.cbEnabled = false;
    this.cpService.start().subscribe({
      complete: () => {
          this.cbEnabled = true;
          this.cpService.isTransportActive().subscribe((status: IsMQConnected) => {
            this.utils.activeMQTransportActive = status.transportActive;
            this.cps = this.utils.cloudProxyRunning = true;
          });
        },
      error: (reason) => {
        this.reporting().errorMessage = reason;
        this.cbEnabled = true;
      }
    });
  }

  ngOnInit(): void {
    this.isGuest = this.utils.isGuestAccount;
    let serverUrl: string = (window.location.protocol == 'http:' ? 'ws://' : 'wss://') + window.location.host + '/stomp';
    this.client = new Client({
      brokerURL: serverUrl,
      reconnectDelay: 2000,
      heartbeatOutgoing: 120000,
      heartbeatIncoming: 120000,
      onConnect: () => {
        this.nvrloginstatusSubscription = this.client.subscribe('/topic/nvrloginstatus', (message: IMessage) => {
          if (message.body) {
            let msgObj = JSON.parse(message.body);
            switch (msgObj.status) {
              case "working":
                this.reporting().warningMessage = msgObj.message;
                break;
              case "success":
                this.reporting().successMessage = msgObj.message;
              break;
              case "fail":
                this.reporting().errorMessage = new HttpErrorResponse({error: msgObj.message});
                break;
              default:
                this.reporting().errorMessage = new HttpErrorResponse({error: "Unknown message from server"});
            }
            if (msgObj.message === 'logoff' && this.isGuest) {
              window.location.href = 'logout';
              console.log(message.body);
            }
          }
        });
      },
      debug: () => {
      }
    });
    this.client.activate();
  }

  setCloudProxyStatus($event: MatCheckboxChange) {
    $event.checked ? this.start() : this.stop();
  }

  ngOnDestroy(): void {
    this.nvrloginstatusSubscription.unsubscribe();
  }

  protected readonly UtilsService = UtilsService;
}
