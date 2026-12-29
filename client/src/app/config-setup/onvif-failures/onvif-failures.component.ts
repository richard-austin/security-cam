import {
  AfterViewInit,
  Component,
  input,
  InputSignal,
  OnInit,
  output,
  OutputEmitterRef,
  signal, model, inject, computed
} from '@angular/core';
import {CameraService} from "../../cameras/camera.service";
import {Camera} from "../../cameras/Camera";
import {ReportingComponent} from "../../reporting/reporting.component";
import {BehaviorSubject} from "rxjs";
import {UntypedFormArray, UntypedFormControl, UntypedFormGroup, Validators} from "@angular/forms";
import {SharedModule} from "../../shared/shared.module";
import {SharedAngularMaterialModule} from "../../shared/shared-angular-material/shared-angular-material.module";
import {UtilsService} from "../../shared/utils.service";

@Component({
  selector: 'app-onvif-failures',
  templateUrl: './onvif-failures.component.html',
  styleUrls: ['./onvif-failures.component.scss'],
  imports: [
    SharedModule,
    SharedAngularMaterialModule
  ],
  standalone: true
})
export class OnvifFailuresComponent implements OnInit, AfterViewInit {
  failedList = model.required<Map<string, string>>();
  hasFailed = model.required<boolean>();

  cameras: InputSignal<Map<string, Camera>> = input.required<Map<string, Camera>>();
  reporting: InputSignal<ReportingComponent> = input.required<ReportingComponent>();
  fixUpCamerasData: OutputEmitterRef<void> = output<void>();

  list$!: BehaviorSubject<[string, string][]>;
  failControls!: UntypedFormArray;
  onvifUserName: string = "";
  onvifPassword: string = "";
  gettingCameraDetails = signal<boolean>(false);
  private dataSource  = computed(() => Array.from(this.failedList()))
  onvifUrl!: string;

  readonly displayedColumns: string[] = ['onvifUrl', 'error', 'onvifUser', 'onvifPassword', 'discover'];
  private cameraSvc = inject(CameraService);

  constructor() {
  }

  discover(onvifUrl: string, onvifUserName: string, onvifPassword: string) {
    this.gettingCameraDetails.set(true);
    this.onvifUrl = onvifUrl
    this.cameraSvc.discoverCameraDetails(onvifUrl, onvifUserName, onvifPassword).subscribe({
      next: (result: { cam: Camera, failed: Map<string, string> }) => {
        if (result.failed.size == 1) {
          const fKey = result.failed.keys().next().value;
          if (fKey !== undefined && !this.failedList().has(fKey)) {
            const fVal = result.failed.values().next().value;
            if (fVal !== undefined) {
              // 1. Create a new Map reference so the model signal detects the change
              const updatedFailures = new Map(this.failedList());
              updatedFailures.set(fKey, fVal);
              this.failedList.set(updatedFailures);
              this.hasFailed.set(this.failedList().size > 0);
            }
          }
        }
        if (result.cam !== undefined) {
          this.cameras().set('camera' + (this.cameras().size + 1), result.cam);
          this.fixUpCamerasData.emit();

          // 1. Create a new Map reference so the model signal detects the change
          const updatedFailures = new Map(this.failedList());
          updatedFailures.delete(onvifUrl);
          this.failedList.set(updatedFailures);

          // 2. Refresh the child's table/controls if items remain
          if (updatedFailures.size > 0) {
            this.setupTableFormControls();
          }

          // 3. Update hasFailed LAST (setting this to false will destroy this component via @if)
          this.hasFailed.set(updatedFailures.size > 0);
        } else {
          let msg = "Couldn't get camera details: - ";
          if (result.failed !== undefined && result.failed.size > 0)
            msg += result.failed.entries().next().value
          this.reporting().warningMessage = msg
        }
        this.gettingCameraDetails.set(false);
      },
      error:
        reason => {
          this.gettingCameraDetails.set(false);
          this.reporting().errorMessage = reason;
        }
    });
  }

  setupTableFormControls() {
    this.list$ = new BehaviorSubject<[string, string][]>(this.dataSource());
    const toFailureGroups = this.list$.value.map(camera => {
      return new UntypedFormGroup(
        {
          onvifUserName: new UntypedFormControl({
            value: this.onvifUserName,
            disabled: this.gettingCameraDetails()
          }, [Validators.maxLength(20), Validators.minLength(0), Validators.pattern(/^[a-zA-Z0-9](_(?!([._]))|\.(?!([_.]))|[a-zA-Z0-9]){3,18}[a-zA-Z0-9]$/)]),
          onvifPassword: new UntypedFormControl({
            value: this.onvifPassword,
            disabled: this.gettingCameraDetails()
          }, [Validators.maxLength(25), Validators.minLength(0), Validators.pattern(/^(?=.*[A-Za-z])(?=.*\d)(?=.*[@$!%*#?&])[A-Za-z\d@$!%*#?&]{8,64}$/)])
        });
    });

    this.failControls = new UntypedFormArray(toFailureGroups);

    // Ensure camera form controls highlight immediately if invalid
    for (let i = 0; i < this.failControls.length; ++i) {
      this.failControls.at(i).markAllAsTouched();
    }
  }

  getControl(index: number, fieldName: string): UntypedFormControl {
    return this.failControls?.at(index).get(fieldName) as UntypedFormControl;
  }

  anyInvalid(i: number): boolean {
    return this.failControls?.at(i).invalid;
  }

  // private update(index: number, field: string, value: any) {
  //   Array.from(this.failures.values()).forEach((cam: Camera, i) => {
  //     if (i === index) { // @ts-ignore
  //       cam[field] = value;
  //     }
  //   });
  // }
  //
  // updateField(index: number, field: string) {
  //   const control = this.getControl(index, field);
  //   if (control) {
  //     this.update(index, field, control.value);
  //   }
  // }

  ngAfterViewInit(): void {
  }

  ngOnInit(): void {
    this.setupTableFormControls();
  }

  protected readonly UtilsService = UtilsService;
}
