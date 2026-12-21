import {Component, OnInit, Signal, viewChild, signal, computed, model} from '@angular/core';
import {ReportingComponent} from '../reporting/reporting.component';
import {MatCheckbox, MatCheckboxChange} from '@angular/material/checkbox';
import {OnDestroy} from '@angular/core';
import {MatSelect} from '@angular/material/select';
import {firstValueFrom, timer} from 'rxjs';
import {HttpErrorResponse} from '@angular/common/http';
import {UntypedFormControl, UntypedFormGroup, Validators} from '@angular/forms';
import {CurrentWifiConnection} from '../shared/current-wifi-connection';
import {WifiDetails} from '../shared/wifi-details';
import {WifiUtilsService} from '../shared/wifi-utils.service';
import {WifiConnectResult} from '../shared/wifi-connect-result';
import {IPDetails} from '../shared/IPDetails';
import {SharedModule} from "../shared/shared.module";
import {SharedAngularMaterialModule} from "../shared/shared-angular-material/shared-angular-material.module";
import {UtilsService} from "../shared/utils.service";

@Component({
  selector: 'app-wifi-settings',
  templateUrl: './wifi-settings.component.html',
  styleUrls: ['./wifi-settings.component.scss'],
  imports: [SharedModule, SharedAngularMaterialModule]
})
export class WifiSettingsComponent implements OnInit, OnDestroy {
  selector: Signal<MatSelect> = viewChild.required('selector');
  selectedAccessPoint = model<string>('');
  wifiStatusCheckbox: Signal<MatCheckbox> = viewChild.required('wifiStatusCheckbox');
  reporting: Signal<ReportingComponent> = viewChild.required(ReportingComponent);

  wifiEnabled = signal<boolean>(false);
  currentWifiConnection: CurrentWifiConnection = new CurrentWifiConnection();
  wifiList = signal<WifiDetails[]>([]);
  ethernetConnectionStatus = signal<string>('');
  loading = signal<boolean>(true);
  needPassword = signal<boolean>(false);
  connecting = signal<boolean>(false);
  labelText = computed(() => {
    if (this.loading()) return 'Loading...';
    return this.wifiEnabled() ? 'Select Wi-Fi Access Point' : 'Wi-Fi Is Off';
  });

  enterPasswordForm!: UntypedFormGroup;
  private password: string | undefined;
  isReady = signal<boolean>(false);

  constructor(private wifiUtilsService: WifiUtilsService) {
  }

  showWifi() {
    this.loading.set(true);
    this.wifiUtilsService.getCurrentWifiConnection().subscribe({
      next: (result: any) => {
        // Populate the existing signals rather than overwriting the class instance
        const ap = typeof result.accessPoint === 'function'
          ? result.accessPoint()
          : (result.accessPoint ?? '');
        const lines = typeof result.lines === 'function'
          ? result.lines()
          : (result.lines ?? []);

        this.currentWifiConnection.accessPoint.set(ap);
        this.currentWifiConnection.lines.set(lines);

        this.selectedAccessPoint.set(ap);
        this.loading.set(false);
      },
      error: (reason) => {
        this.loading.set(false);
        this.reporting().errorMessage = reason;
      }
    });
  }

  cancelPasswordEntry() {
    this.needPassword.set(false);
    this.selectedAccessPoint.set(this.currentWifiConnection.accessPoint());
    this.reporting().dismiss();
  }

  getLocalWifiDetails(): void {
    if (this.wifiEnabled()) {
      this.wifiUtilsService.getLocalWifiDetails().subscribe({
        next: (result) => {
          this.wifiList.set([]);
          this.wifiList.set(result
            .filter(this.onlyUnique)
            .sort((a, b) => parseInt(b.signal) - parseInt(a.signal)));
          this.showWifi();
        },
        error:
          reason => {
            this.reporting().errorMessage = reason;
          }
      });
    }
  }

  setWifiStatus($event: MatCheckboxChange) {
    let status: string = $event.checked ? 'on' : 'off';
    this.loading.set(true);
    if (this.ethernetConnectionStatus() === 'ETHERNET_IN_USE') {
      this.wifiUtilsService.setWifiStatus(status).subscribe({
        next: (result) => {
          this.wifiEnabled.set(result.status === 'on');
          if (this.wifiEnabled()) {
            // Allow time for the Wi-Fi connection to re-establish so nmcli can detect it
            timer(10000).subscribe(() => {
              this.getLocalWifiDetails();
              this.loading.set(false);
            });
          } else {
            //this.wifiList.set([]);
            this.selectedAccessPoint.set('');
            this.currentWifiConnection.accessPoint.set('');
            this.loading.set(false);
          }
        },
        error:
          reason => {
            this.wifiStatusCheckbox().checked = true;
            this.loading.set(false);
            this.reporting().errorMessage = reason;
          }
      });
    } else {
      this.wifiStatusCheckbox().checked = true;
      this.loading.set(false);
    }
  }

  connect() {
    if (this.needPassword()) {
      this.password = this.getFormControl(this.enterPasswordForm, 'password').value;
    } else {
      this.password = undefined;
    }
    this.connecting.set(true);
    this.wifiUtilsService.setUpWifi(this.selector().value, this.password).subscribe({
      next: (result) => {
        this.reporting().successMessage = JSON.parse(result.response)?.message;
        this.currentWifiConnection.accessPoint.set(this.selector().value);
        this.connecting.set(false);
        this.needPassword.set(false);
      },
      error: (reason) => {
        this.connecting.set(false);
        let err: WifiConnectResult = reason.error;
        let response: any = JSON.parse(err.message);

        if (err.errorCode === 400) {
          if (response.returncode == 4) // nmcli return code 4: "Connection activation failed.",
          {
            if (this.needPassword())
              this.reporting().warningMessage = 'Incorrect password for ' + this.selector().value + ", Please try again";
            else {
              this.reporting().warningMessage = 'Please enter the password for ' + this.selector().value;
              this.needPassword.set(true);
            }
          } else if (response.returncode == 11)
            this.reporting().warningMessage = response.message;
        } else {
          this.reporting().errorMessage = new HttpErrorResponse({error: response.message});
        }
      }
    });
  }

  onSelectorChange() {
    this.needPassword.set(false);
    this.reporting().dismiss();
  }

  /**
   * onlyUnique: Show only one instance of each Wi-Fi access point name on the selector (maybe one for 2.4/5.0GHz etc)
   * @param value
   * @param index
   * @param self
   */
  onlyUnique(value: WifiDetails, index: number, self: WifiDetails[]) {
    let val: WifiDetails | undefined = self.find(a => a.ssid == value.ssid);
    if (val !== undefined && val.ssid !== '') {
      return self.indexOf(val) === index;
    }

    return false;
  }

  getFormControl(formGroup: UntypedFormGroup, fcName: string): UntypedFormControl {
    return formGroup.get(fcName) as UntypedFormControl;
  }

  hasError = (controlName: string, errorName: string): boolean => {
    return this.enterPasswordForm.controls[controlName].hasError(errorName);
  }

  anyInvalid(): boolean {
    return this.enterPasswordForm.invalid && this.needPassword();
  }

  ngOnInit(): void {
    this.isReady.set(false);
    this.needPassword.set(false);
    this.wifiUtilsService.checkEthernetInUseNVR().subscribe({
        next: async (result) => {
          this.ethernetConnectionStatus.set(result.status);

          if (result.status !== 'NO_ETHERNET') {
            // We are overriding the result from the API call from here because that is intended for when the Cloud service is used
            this.ethernetConnectionStatus.set('ETHERNET_IN_USE');
            try {
              let x: IPDetails[] = await firstValueFrom(this.wifiUtilsService.getActiveIPAddresses());
              x.forEach((details: IPDetails) => {
                const idxSlash: number = details.ip.indexOf('/');
                const ip: string = details.ip.substring(0, idxSlash);
                if (details.cd.con_type === 'ethernet' && ip === window.location.hostname) {
                  this.ethernetConnectionStatus.set('ETHERNET_IN_USE');
                }
              });
              this.isReady.set(true);
            } catch (e: any) {
              this.reporting().errorMessage = e;
            }
          }
          this.isReady.set(true);
        },
        error: reason => {
          this.reporting().errorMessage = reason;
        },
        complete: () => {
        }
      }
    );

    this.wifiUtilsService.checkWifiStatus().subscribe({
      next:
        (result) => {
          this.wifiEnabled.set(result.status === 'on');
          if (this.wifiEnabled()) {
            this.getLocalWifiDetails();
          } else {
            this.loading.set(false);
          }
        },
      error:
        reason => {
          this.reporting().errorMessage = reason;
        }
    });

    this.enterPasswordForm = new UntypedFormGroup({
      password: new UntypedFormControl(this.password, [Validators.required, Validators.minLength(8), Validators.maxLength(35)]),
    }, {updateOn: 'change'});
    this.enterPasswordForm.markAllAsTouched();
  }

  ngOnDestroy(): void {
  }

  protected readonly UtilsService = UtilsService;
}
