import {
  AfterViewInit,
  Component,
  input,
  OnInit,
  output,
  OutputEmitterRef,
  ChangeDetectionStrategy
} from '@angular/core';
import {UntypedFormControl, UntypedFormGroup, Validators} from "@angular/forms";
import {CameraService, OnvifCredentials} from "../../cameras/camera.service";
import {ReportingComponent} from "../../reporting/reporting.component";
import {Encryption} from "./encryption";
import {SharedModule} from "../../shared/shared.module";
import {SharedAngularMaterialModule} from "../../shared/shared-angular-material/shared-angular-material.module";
import {UtilsService} from "../../shared/utils.service";

@Component({
  selector: 'app-camera-credentials',
  templateUrl: './onvif-credentials.component.html',
  styleUrls: ['./onvif-credentials.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [
    SharedModule,
    SharedAngularMaterialModule
  ],
})
export class OnvifCredentialsComponent implements OnInit, AfterViewInit {

  hideDialogue: OutputEmitterRef<void> = output<void>();
  haveOnvifCredentials: OutputEmitterRef<void> = output<void>();
  username: string = "";
  password: string = "";
  cred: string = "";
  reporting = input.required<ReportingComponent>();
  setPasswordForm = input<UntypedFormGroup>(new UntypedFormGroup({
    cameraUserName: new UntypedFormControl(this.username, [Validators.required, Validators.maxLength(20), Validators.pattern("^[a-zA-Z0-9](_(?!(\.|_))|\.(?!(_|\.))|[a-zA-Z0-9]){3,18}[a-zA-Z0-9]$")]),
    cameraPassword: new UntypedFormControl(this.password, [Validators.required, Validators.maxLength(25), Validators.pattern("^(?=.*[A-Za-z])(?=.*\\d)(?=.*[@$!%*#?&])[A-Za-z\\d@$!%*#?&]{8,}$")]),
    cred: new UntypedFormControl(this.cred, []),
  }, {updateOn: "change"}));

  constructor(private camSvc: CameraService) {
  }

  usernameTooltip: string = "Enter the user name for administrative access to the cameras. Note this is to give this application access to the cameras not to set it on the cameras.";
  passwordTooltip: string = "Enter the password for administrative access to the cameras. Note this is to give this application access to the cameras not to set it on the cameras.";

  hidePasswordDialogue() {
    this.hideDialogue.emit();
  }

  async updateCredentials() {
    let username = this.getFormControl('cameraUserName').value;
    let password = this.getFormControl('cameraPassword').value;
    let creds: OnvifCredentials = new OnvifCredentials();
    creds.password = password;
    creds.userName = username;
    const jsonCreds = JSON.stringify(creds);
    const crypto: Encryption = new Encryption(this.camSvc.publicKey);

    const strCreds = await crypto.encrypt(jsonCreds);
    this.getFormControl("cred").setValue(strCreds);
    this.hidePasswordDialogue();
  }

  getFormControl(fcName: string): UntypedFormControl {
    return this.setPasswordForm().get(fcName) as UntypedFormControl;
  }

  anyInvalid(): boolean {
    return this.setPasswordForm().invalid || false;
  }

  ngOnInit(): void {
  }

  ngAfterViewInit(): void {
    this.setPasswordForm().markAllAsTouched();
  }

  protected readonly UtilsService = UtilsService;
}
