import {
  AfterViewChecked,
  AfterViewInit,
  Component,
  ElementRef, HostListener, inject,
  isDevMode,
  OnDestroy,
  OnInit, Signal, signal, viewChild,
  viewChildren,
  ChangeDetectionStrategy
} from '@angular/core';
import {CameraService} from '../cameras/camera.service';
import {Camera, CameraParamSpec, Stream} from "../cameras/Camera";
import {ReportingComponent} from '../reporting/reporting.component';
import {
  AbstractControl, FormArray,
  UntypedFormArray,
  UntypedFormControl,
  UntypedFormGroup,
  ValidationErrors,
  ValidatorFn,
  Validators
} from "@angular/forms";
import {MatCheckboxChange} from '@angular/material/checkbox';
import {MatSelectChange} from '@angular/material/select';
import {BehaviorSubject} from 'rxjs';
import {HttpErrorResponse} from "@angular/common/http";
import {DomSanitizer, SafeResourceUrl} from '@angular/platform-browser';
import {UtilsService} from '../shared/utils.service';
import {OnvifCredentialsComponent} from "./camera-credentials/onvif-credentials.component";
import {OnvifFailuresComponent} from "./onvif-failures/onvif-failures.component";
import {SharedAngularMaterialModule} from "../shared/shared-angular-material/shared-angular-material.module";
import {AddAsOnvifDeviceComponent} from "./add-as-onvif-device/add-as-onvif-device.component";
import {SharedModule} from "../shared/shared.module";
import {RecordingSetupComponent} from "./recording-setup/recording-setup.component";
import {CanComponentDeactivate, CanDeactivateType} from "../guards/can-deactivate.guard";
import {ConfirmCanDeactivateComponent} from "./confirm-can-deactivate/confirm-can-deactivate.component";
import {RowDeleteConfirmComponent} from "./row-delete-confirm/row-delete-confirm.component";

export function validateTrueOrFalse(fieldCondition: {}): ValidatorFn {
  return (control: AbstractControl): ValidationErrors | null => {
    let invalidValue: boolean = control.value != true && control.value !== false;
    return invalidValue ? fieldCondition : null;
  }
}

@Component({
  selector: 'app-config-setup',
  templateUrl: './config-setup.component.html',
  styleUrls: ['./config-setup.component.scss'],
  imports: [
    SharedModule,
    SharedAngularMaterialModule,
    OnvifCredentialsComponent,
    OnvifFailuresComponent,
    AddAsOnvifDeviceComponent,
    RecordingSetupComponent,
    RowDeleteConfirmComponent,
    ConfirmCanDeactivateComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  schemas: [],
})
export class ConfigSetupComponent implements CanComponentDeactivate, OnInit, AfterViewInit, AfterViewChecked, OnDestroy {
  @HostListener('window:beforeunload', ['$event'])
  unloadNotification($event: BeforeUnloadEvent) {
    if (this.dataHasChanged() || this.anyInvalid()) {
      $event.preventDefault();
    }
  }

  @HostListener('window:unload', ['$event'])
  beforeunload($event: any) {
  }

  downloading = signal(true);
  updating = signal(false);
  discovering = signal(false);
  cameras: Map<string, Camera> = new Map<string, Camera>();
  cameraColumns = ['sorting', 'camera_id', 'creds', 'delete', 'expand', 'name', 'cameraParamSpecs', 'recording', 'address', 'snapshotUri', 'useRtspAuth', 'rtspTransport', 'backchannelAudioSupported', 'ptzControls', 'onvifHost'];
  cameraFooterColumns = ['buttons'];

  expandedElement = signal<string>("");
  streamColumns = ['stream_id', 'delete', 'descr', 'audio', 'audio_encoding', 'audio_sample_rate', 'netcam_uri', 'defaultOnMultiDisplay'];
  streamFooterColumns = ['buttons']
  camControls = signal<UntypedFormArray>(new UntypedFormArray([]));
  list$!: BehaviorSubject<Camera[]>;
  confirmSave: boolean = false;
  confirmRestore = signal<boolean>(false);
  confirmNew: boolean = false;
  confirmNewLookup: boolean = false;
  snapshotLoading = signal<boolean>(false);
  snapshot: SafeResourceUrl | String = '';
  snapShotKey = signal<number>(-1);
  camForCredentialsEntry = signal<number>(-1);
  camForRecordingSetup = signal<string>("");
  showAddCameraDialogue = signal<boolean>(false);
  isGuest: boolean = true;
  gettingCameraDetails: boolean = false;
  savedDataHash: string = "";
  haveOnvifCredentials: boolean = false;
  showOnvifCredentialsForm: boolean = false;

  failed: Map<string, string> = new Map<string, string>();
  checkDeactivate = signal<boolean>(false);
  showCameraDeleteConfirm = signal<string>('');
  showStreamDeleteConfirm = signal<string>('');

  animationEnter = signal('enter-animation');
  animationLeave = signal('leaving-animation');

  reporting: Signal<ReportingComponent> = viewChild.required<ReportingComponent>('errorReporting');
  scrollableContent: Signal<ElementRef<HTMLElement> | undefined> = viewChild<ElementRef<HTMLElement>>('scrollable_content');
  recordingSetupComponents: Signal<readonly RecordingSetupComponent[]> = viewChildren(RecordingSetupComponent);

  protected cameraSvc: CameraService = inject(CameraService);
  private utils: UtilsService = inject(UtilsService);
  private sanitizer: DomSanitizer = inject(DomSanitizer);

  constructor() {
  }

  validateSampleRate(): ValidatorFn {
    return (control: AbstractControl): ValidationErrors | null => {
      const sampleRate = control.value;
      const invalid = sampleRate < 3000 || sampleRate > 64000;
      let error: any = {limits: {value: control.value}};
      return invalid ? error : null;
    };
  }

  getCamControl(index: number, fieldName: string): UntypedFormControl {
    return this.camControls().at(index).get(fieldName) as UntypedFormControl;
  }

  setPTZControlsCheckboxDisabledState(index: number): boolean {
    let ptzc: UntypedFormControl = this.getCamControl(index, 'ptzControls');

    let ovhc: UntypedFormControl = this.getCamControl(index, 'onvifHost')
    if (ovhc.value == '')
      ptzc.setValue(false);  // Ensure PTZ is set to "off" if onvifHost has the (valid) value empty
    return ovhc.value == '' || !ovhc.valid;
  }

  updateCam(index: number, field: string, value: any) {
    Array.from(this.cameras.values()).forEach((cam: Camera, i) => {
      if (i === index) { // @ts-ignore
        cam[field] = value;
      }
    });
  }

  updateCamField(index: number, field: string) {
    const control = this.getCamControl(index, field);
    if (control) {
      this.updateCam(index, field, control.value);
    }
  }

  getStreamControl(camIndex: number, streamIndex: number, fieldName: string): UntypedFormControl {
    let camera = this.camControls().at(camIndex);
    let streams = camera.get('streams');
    let streamFormGroup = streams?.get(streamIndex.toString());
    let streamControl = streamFormGroup?.get(fieldName);

    return streamControl as UntypedFormControl;
  }

  updateStream(camIndex: number, streamIndex: number, field: string, value: any) {
    Array.from(  // Streams
      Array.from( // Cameras
        this.cameras.values())[camIndex].streams.values()).forEach((stream: Stream, i) => {
      if (i === streamIndex) { // @ts-ignore
        stream[field] = value;
      }
    });
  }

  updateStreamField(camIndex: number, streamIndex: number, field: string) {
    const control = this.getStreamControl(camIndex, streamIndex, field);
    if (control) {
      this.updateStream(camIndex, streamIndex, field, control.value);
    }
  }

  updateAudioEncoding($event: MatSelectChange, stream: Stream) {
    stream.audio_encoding = $event.value;
    stream.audio = $event.value !== "None";
  }

  /**
   *
   * @param camera
   * Get the actual CameraParamSpec object used for the control rather than the copy of it returned from the API
   * call. If we don't do this, the selector won't show the correct setting.
   */
  getCameraParamSpecsReferenceCopy(camera: Camera): CameraParamSpec {
    if (camera?.cameraParamSpecs?.camType === undefined)
      return this.cameraSvc.cameraParamSpecs[0];  // Return the Not Listed option
    else
      return this.cameraSvc.cameraParamSpecs.find((spec) => camera.cameraParamSpecs.camType === spec.camType) as CameraParamSpec;
  }

  getCameraAddressDisabledState(camera: Camera): boolean {
    return false; // Never disabled now
    // if (camera?.cameraParamSpecs?.camType === undefined)
    //   return true;
    // else
    //   return camera.cameraParamSpecs.camType !== cameraType.sv3c && camera.cameraParamSpecs.camType !== cameraType.zxtechMCW5B10X;
  }

  getCameraDeleteDisabledState(cam: { key: string, value: Camera }): boolean {
    return this.cameras.size <= 1 || this.confirmSave || this.confirmNew || this.camForRecordingSetup() === cam.key;
  }

  getStreamDeleteDisabledState(cam: { value: Camera; key: string; }, streamKey: string): boolean {
    const camera: Camera = cam.value;
    // if (camera !== undefined) {
    //   // @ts-ignore
    //   const stream = camera.streams[streamKey];
    //   let motionTriggeredRecording = false;
    //
    //   camera.streams.forEach((stream) => {
    //     if (stream.motion.trigger_recording_on === streamKey)
    //       motionTriggeredRecording = true;
    //   })
    //   const isInvolvedWithRecording = (camera.recordingStream === streamKey) ||
    //     ((stream !== undefined) ? stream!.motion.enabled : false);
    //   return (camera.streams.size <= 1) || this.confirmSave ||
    //     this.confirmNew ||
    //     isInvolvedWithRecording ||
    //     motionTriggeredRecording ||
    //     this.camForRecordingSetup === cam.key;
    // }
    return false;
  }

  checkForMaskFileReUse(): boolean {
    const maskFiles: Set<string> = new Set<string>();
    let retVal = false;
    this.recordingSetupComponents().forEach((r) => {
      const maskFileName = r.getMaskFileName();
      if (maskFileName) {
        if (maskFiles.has(maskFileName)) {
          this.reporting().errorMessage = new HttpErrorResponse({error: "Mask file " + maskFileName + " is already in use"});
          retVal = true;
        } else
          maskFiles.add(maskFileName)
      }
    });
    return retVal;
  }

  camKey(index: number): string {
    return 'camera' + (index + 1);
  }

  streamKey(index: number): string {
    return 'stream' + (index + 1);
  }

  getCredentialsControls(index: number): UntypedFormGroup {
    return this.camControls().at(index).get("setPasswordForm") as UntypedFormGroup;
  }

  /**
   * setUpTableFormControls: Associate a FormControl with each editable field on the table
   */
  setUpTableFormControls(): void {
    let streamControls: UntypedFormArray[] = [];

    this.list$ = new BehaviorSubject<Camera[]>(Array.from(this.cameras.values()));

    const toCameraGroups = this.list$.value.map((camera) => {
      let streamList$: BehaviorSubject<Stream[]> = new BehaviorSubject<Stream[]>(Array.from(camera.streams.values()));

      const toStreamGroups = streamList$.value.map((stream: Stream) => {
        return new UntypedFormGroup({
          descr: new UntypedFormControl({
            value: stream.descr,
            disabled: false
          }, [Validators.required, Validators.maxLength(20), Validators.pattern(/^[a-zA-Z0-9\\ ]{2,20}$/)]),
          audio: new UntypedFormControl(stream.audio, [Validators.required]),
          audio_encoding: new UntypedFormControl({
            value: stream.audio_encoding,
            disabled: !stream.audio
          }, [Validators.required, Validators.pattern(/^(AAC|G711|)$/)]),
          audio_sample_rate: new UntypedFormControl({
            value: stream.audio_sample_rate,
            disabled: !stream.audio || stream.audio_encoding === 'None'
          }, [this.validateSampleRate()]),
          netcam_uri: new UntypedFormControl(stream.netcam_uri, [Validators.required, Validators.pattern(/\b((rtsp):\/\/[-\w]+(\.\w[-\w]*)+|(?:[a-z0-9](?:[-a-z0-9]*[a-z0-9])?\.)+(?: com\b|edu\b|biz\b|gov\b|in(?:t|fo)\b|mil\b|net\b|org\b|[a-z][a-z]\b))(\\:\d+)?(\/[^.!,?;"'<>()\[\]{}\s\x7F-\xFF]*(?:[.!,?]+[^.!,?;"'<>()\[\]{}\s\x7F-\xFF]+)*)?/)]),
        }, {updateOn: "change"});
      });

      streamControls.push(new UntypedFormArray(toStreamGroups));
      const onvifHostRegex = /^((([0-9]|[1-9][0-9]|1[0-9]{2}|2[0-4][0-9]|25[0-5])\.){3}([0-9]|[1-9][0-9]|1[0-9]{2}|2[0-4][0-9]|25[0-5]))($|:([0-9]{1,4}|6[0-5][0-5][0-3][0-5])$)/;
      return new UntypedFormGroup({
        streams: new UntypedFormArray(toStreamGroups),
        name: new UntypedFormControl(camera.name, [Validators.required, Validators.maxLength(25)]),

        setPasswordForm:  new UntypedFormGroup({
          cameraUserName: new UntypedFormControl("", [Validators.required, Validators.maxLength(20), Validators.pattern("^[a-zA-Z0-9](_(?!(\.|_))|\.(?!(_|\.))|[a-zA-Z0-9]){3,18}[a-zA-Z0-9]$")]),
          cameraPassword: new UntypedFormControl("", [Validators.required, Validators.maxLength(25), Validators.pattern("^(?=.*[A-Za-z])(?=.*\\d)(?=.*[@$!%*#?&])[A-Za-z\\d@$!%*#?&]{8,}$")]),
          cred: new UntypedFormControl(camera.cred, [Validators.required]),
        }, {updateOn: "change"}),

        address: new UntypedFormControl({
          value: camera.address,
          disabled: this.getCameraAddressDisabledState(camera)
        }, [Validators.pattern(/\b((25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)(\.|$)){4}\b/)]),
        cameraParamSpecs: new UntypedFormControl({
          value: this.getCameraParamSpecsReferenceCopy(camera),
          disabled: false
        }, [Validators.maxLength(55)]),
        snapshotUri: new UntypedFormControl({
          value: camera.snapshotUri,
          disabled: false
        }, [Validators.maxLength(150)]),
        ptzControls: new UntypedFormControl({
          value: camera.ptzControls,
          disabled: camera.onvifHost.length === 0 || !onvifHostRegex.test(camera.onvifHost),
        }, [validateTrueOrFalse({ptzControls: true})]),
        onvifHost: new UntypedFormControl({
          value: camera.onvifHost,
          disabled: false,
        }, [Validators.maxLength(25),
          Validators.pattern(onvifHostRegex)]),
        useRtspAuth: new UntypedFormControl({
          value: camera.useRtspAuth == undefined ? false : camera.useRtspAuth,
          disabled: false,
        }, [validateTrueOrFalse({useRtspAuth: true})]),
        rtspTransport: new UntypedFormControl({
          value: camera.rtspTransport,
          disabled: false,
        }, [Validators.required, Validators.pattern(/^(udp|tcp)$/)]),
        audioBackChannel: new UntypedFormControl({
          value: camera.backchannelAudioSupported,
          disabled: false,
        }, [Validators.required]),
      }, {updateOn: "change"});
    });
    let camControls = new UntypedFormArray(toCameraGroups);

    // Ensure camera form controls highlight immediately if invalid
    for (let i = 0; i < camControls.length; ++i) {
      camControls.at(i).markAllAsTouched();
    }

    // Ensure stream form controls highlight immediately if invalid
    streamControls.forEach((fa: UntypedFormArray) => {
      for (let i = 0; i < fa.length; ++i) {
        fa.at(i).markAllAsTouched();
      }
    });
    this.camControls.set(camControls);
    this.camControls().controls = [...camControls.controls];
    this.savedDataHash = JSON.stringify(this.camControls().getRawValue());
  }

  /**
   * deleteCamera: Delete a camera from the cameras map
   * @param key
   */
  deleteCamera(key: number): boolean {
    this.camControls().removeAt(key);
    this.camControls().controls = [...this.camControls().controls];
    return true;
  }

  /**
   * deleteStream: Delete a stream from the streams map
   * @param camKey
   * @param streamKey
   */
  deleteStream(camKey: number, streamKey: number): boolean {
    let retVal: boolean = false;
    const cam = this.camControls().at(camKey);
    if (cam !== undefined) {
      const streams = cam.get('streams') as FormArray;
      if (streams) {
        streams.removeAt(streamKey);
        streams.controls = [...streams.controls];
        this.expandedElement.set(this.camKey(camKey));
      }
    }
    return retVal;
  }

  /**
   * FixUpCamerasData: Fix the key names in the cameras and streams maps, so they follow the sequence
   *                   camera1, camera2 or stream1, stream 2 etc. This is run after deleting an item
   *                   from the map. Also number the live streams and recording uri's logically
   */
  FixUpCameraData(): void {
    return;
    let camNum: number = 1;
    let streamNum: number = 1;  // Stream number on camera
    let retVal: Map<string, Camera> = new Map<string, Camera>();

    this.cameras.forEach((camera: Camera) => {
      let streamMap: Map<string, Stream> = new Map<string, Stream>();
      if (camera.cameraParamSpecs === undefined || camera.cameraParamSpecs === null)
        camera.cameraParamSpecs = this.cameraSvc._cameraParamSpecs[0];

      // First clear the recording objects in all the streams as we will set them up in the stream processing which follows.
      // Also set the absolute stream number
      camera.streams.forEach((stream: Stream) => {
        stream.recording.enabled = false
      });
      // Process the streams
      camera.streams.forEach((stream, streamKey) => {
        if (stream.audio_encoding === "")
          stream.audio_encoding = "None";

        if (isDevMode()) {  // Development mode
          stream.media_server_input_uri = "http://localhost:8080/live/stream?suuid=cam" + camNum + "-stream" + streamNum;
          stream.uri="/stream?suuid=cam" + camNum + "-stream" + streamNum;
          //stream.uri = "https://localhost:8089/stream?suuid=cam" + camNum + "-stream" + streamNum;
          if (stream.netcam_uri === '')
            stream.netcam_uri = 'rtsp://';

          if (camera.recordingStream !== 'none' && camera.recordingStream === streamKey) {
            stream.recording.enabled = true;
            stream.recording.stream_name = "cam" + camNum + "-stream" + streamNum;
            stream.recording.uri = 'http://localhost:4200/recording/cam' + camNum + '/';
            stream.recording.location = 'cam' + camNum;
            stream.motion.trigger_recording_on = 'none';
          } else if (stream.motion.enabled) {
            stream.recording.enabled = true;
            stream.recording.stream_name = "cam" + camNum + "-stream" + streamNum;
            stream.recording.uri = 'http://localhost:4200/recording/cam'+camNum+'_mot/';
            stream.recording.location = 'cam'+camNum+'_mot';
            if (stream.motion.trigger_recording_on !== 'none') {
              let recStreamKey: string = stream.motion.trigger_recording_on;
              // Get the key of the stream on which recordings are to be triggered
              let recStream: Stream = camera.streams.get(recStreamKey) as Stream;
              // Set up the recording
              if (recStream !== undefined) {
                recStream.recording.enabled = true;
                recStream.recording.stream_name = "cam" + camNum + "-" + recStreamKey;
                recStream.recording.uri = 'http://localhost:4200/recording/cam' + camNum + '/';
                recStream.recording.location = 'cam' + camNum;
              }
            }
          }
        } else {  // Production mode
          stream.media_server_input_uri = "http://localhost:8085/live/stream?suuid=cam" + camNum + "-stream" + streamNum;
          stream.uri = "/stream?suuid=cam" + camNum + "-stream" + streamNum;
          if (stream.netcam_uri === '')
            stream.netcam_uri = 'rtsp://';
          if (camera.recordingStream !== 'none' && camera.recordingStream === streamKey) {
            stream.recording.enabled = true
            stream.recording.stream_name = "cam" + camNum + "-stream" + streamNum;
            stream.recording.uri = '/recording/cam' + camNum + '/';
            stream.recording.location = 'cam' + camNum;
            stream.motion.trigger_recording_on = 'none';
          } else if (stream.motion.enabled) {
            stream.recording.enabled = true
            stream.recording.stream_name = "cam" + camNum + "-stream" + streamNum;
            stream.recording.uri = '/recording/cam'+camNum+'_mot/';
            stream.recording.location = 'cam'+camNum+'_mot';
            if (stream.motion.trigger_recording_on !== 'none') {
              let recStreamKey: string = stream.motion.trigger_recording_on;
              // Get the key of the stream on which recordings are to be triggered
              let recStream: Stream = camera.streams.get(recStreamKey) as Stream;
              // Set up the recording
              if (recStream !== undefined) {
                recStream.recording.enabled = true;
                recStream.recording.stream_name = "cam" + camNum + "-" + recStreamKey;
                recStream.recording.uri = '/recording/cam' + camNum + '/';
                recStream.recording.location = 'cam' + camNum;
              }
            }
          }
        }
        streamMap.set('stream' + streamNum, stream);
        ++streamNum;
      });
      streamNum = 1;
      camera.streams = streamMap;
      let newKey = 'camera' + camNum;
      retVal.set(newKey, camera);
      ++camNum;
    });

    this.cameras = retVal;
    this.setUpTableFormControls();
  }

  toggle(camKey: string) {
    this.expandedElement.set(this.expandedElement() === camKey ? "" : camKey);
    this.showStreamDeleteConfirm.set('');
    this.showCameraDeleteConfirm.set('');
    this.camForRecordingSetup.set('');
  }

  lastElement(index: number) {
    return this.camControls().length === index + 1;
  }

  moveUp(camKey: number) {
    if (camKey < this.camControls().length) {
      let cam = this.camControls().at(camKey);
      this.camControls().removeAt(camKey);
      this.camControls().insert(camKey - 1, cam);
      this.camControls().controls = [...this.camControls().controls];
    }
  }

  moveDown(camKey: number) {
    if (camKey >= 0) {
      let cam = this.camControls().at(camKey);
      this.camControls().removeAt(camKey);
      this.camControls().insert(camKey + 1, cam);
      this.camControls().controls = [...this.camControls().controls];
    }
  }

  setDefaultOnMultiDisplayStatus($event: MatCheckboxChange, stream: Stream, cam: Camera) {
    if ($event.checked) {   // Should only ever be checked as we disable the checkbox when it is checked to
      // always retain one stream set as the default
      // First clear the flag on all streams
      cam.streams.forEach((stream: Stream) => {
        stream.defaultOnMultiDisplay = false;
      });
      // Now set the selected one
      stream.defaultOnMultiDisplay = true;
    } else
      $event.source.checked = true;
  }

  setAudioInEnabledStatus($event: MatCheckboxChange, stream: Stream) {
    stream.audio = $event.checked;
    // this.FixUpCamerasData();
  }

  async addCamera() {
    let newCamera: Camera = new Camera();
    let newStream: Stream = new Stream();
    newStream.defaultOnMultiDisplay = true; // Set the first stream defined for the camera to be
                                            // the multi cam display default
    newCamera.streams.set('stream1', newStream);
    this.cameras.set('camera' + (this.cameras.size + 1), newCamera);
  }

  addStream(cam: Camera) {
    cam.streams.set('stream' + (cam.streams.size + 1), new Stream())
  }

  anyInvalid(): boolean {
    let retVal: boolean = false;

    this.camControls().controls.forEach((camControlFormGroup: AbstractControl) => {
      const setPasswordForm = camControlFormGroup.get('setPasswordForm');
      setPasswordForm?.disable();  // Prevent the set password form from invalidation everything because no usernamed/password is entered
      if (camControlFormGroup.invalid)
        retVal = true;
      setPasswordForm?.enable();
    })

    // if (!retVal)
    //   for (let streamFormArrayKey in this.streamControls) {
    //     this.streamControls[streamFormArrayKey].controls.forEach((streamControlFormGroup: AbstractControl) => {
    //       if (streamControlFormGroup.invalid)
    //         retVal = true;
    //     });
    //   }

    return retVal;
  }

  dataHasChanged(): boolean {
    return JSON.stringify(this.camControls().getRawValue()) !== this.savedDataHash;
  }

  restoreConfig() {
    this.ngOnInit();
  //  this.expandedElement.set('');
  }

  commitConfig() {
    this.updating.set(true);
    this.reporting().dismiss();
    this.FixUpCameraData();
    let cams: Map<string, Camera> = new Map(this.cameras);
    // First convert the map to JSON
    let jsonObj: {} = {};

    cams.forEach((cam, key: string) => {
      let newCam: Camera = JSON.parse(JSON.stringify(cam))
      let jsonStreams: {} = {};
      cam.streams.forEach((strValue, strKey: string) => {
        let newStream: Stream = JSON.parse(JSON.stringify(strValue))
        // @ts-ignore
        delete newStream.selected;
        // @ts-ignore
        delete newStream.rec_num;
        // @ts-ignore
        jsonStreams[strKey] = newStream;
      })
      // @ts-ignore
      newCam.streams = jsonStreams;
      // @ts-ignore
      jsonObj[key] = newCam;
    })

    this.cameraSvc.updateCameras(JSON.stringify(jsonObj)).subscribe({
      complete: () => {
        this.reporting().successMessage = "Update Cameras Successful!";
        this.updating.set(false);
        // Update the saved data hash
        this.savedDataHash = JSON.stringify(this.camControls().getRawValue());
      },
      error: reason => {
        this.reporting().errorMessage = reason
        this.updating.set(false);
      }
    });
  }

  /**
   * createNew: Start new configuration with a single camera and stream
   */
  createNew() {
    this.cameras = new Map<string, Camera>();
    this.cameras.set('camera1', new Camera());
    let stream1: Stream = new Stream();
    stream1.defaultOnMultiDisplay = true;  // There must always be just one default on multi display so set it on the only stream.
    this.cameras.get('camera1')?.streams.set('stream1', stream1);
  }

  startOnvifSearch() {
    this.discovering.set(true);
    this.failed = new Map<string, string>();
    this.reporting().dismiss();
    this.cameraSvc.discover().subscribe({
      next: (result: { cams: Map<string, Camera>, failed: Map<string, string> }) => {
        this.cameras = result.cams;
        this.discovering.set(false);
        this.failed = result.failed;
        if (this.cameras.size == 0)
          this.reporting().warningMessage = "No cameras were found on this network"
      },
      error: reason => {
        this.reporting().errorMessage = reason;
        this.discovering.set(false);
      }
    });
  }

  totalNumberOfStreams(): number {
    let totalStreams = 0;
    this.cameras.forEach((cam: Camera) => {
      cam.streams.forEach((stream: Stream) => {
        ++totalStreams;
      })
    })
    return totalStreams;
  }

  getSnapshot(index: number) {
    this.snapshotLoading.set(true);
    this.snapShotKey.set(this.snapShotKey() === -1 ? index : -1);
    const snapshotUri = this.camControls().at(index).get("snapshotUri")?.value;
    const passwordForm = this.camControls().at(index).get("setPasswordForm") as UntypedFormGroup;
    if (passwordForm && this.snapShotKey() === index) {
      const cred = passwordForm.get("cred")?.value;
      if (snapshotUri !== '') {
        this.cameraSvc.getSnapshot(snapshotUri, cred).subscribe({
          next: result => {
            if (result !== null && result.body !== null) {
              let ab = result.body.arrayBuffer()
              ab.then((body => {
                this.snapshot = this.sanitizer.bypassSecurityTrustResourceUrl('data:image/jpeg;base64,' + this.toBase64(body));
                this.snapshotLoading.set(false);
              }))
            }
          },
          error: reason => {
            if (reason.status === 401) {
              this.reporting().warningMessage =
                `Access to camera snapshot at ${snapshotUri} is unauthorised. Please ensure the correct credentials for
              ${this.camKey(index)} is set. (Click on the shield icon on this camera row).`;
            } else {
              this.reporting().errorMessage = reason;
            }
            this.snapshotLoading.set(false);
            this.snapShotKey.set(-1);
          }
        });
      }
    }
  }

  toBase64(data: ArrayBuffer): string {
    let binary: string = '';
    let bytes: Uint8Array = new Uint8Array(data);
    let len: number = bytes.byteLength;
    for (let i = 0; i < len; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return window.btoa(binary);
  }

  checkIfOnvifCredentialsPresent() {
    this.cameraSvc.haveOnvifCredentials().subscribe({
      next: result => {
        this.haveOnvifCredentials = result == "true";
      },
      error: () => {
        this.reporting().errorMessage = new HttpErrorResponse({error: "Couldn't determine if camera credentials are set."});
      }
    });
  }

  allOff() {
    this.camForRecordingSetup.set("");
    this.camForCredentialsEntry.set(-1);
    this.showCameraDeleteConfirm.set('');
    this.showStreamDeleteConfirm.set('');
    this.showAddCameraDialogue.set(false);
    this.showOnvifCredentialsForm = false;
  }

  togglePasswordDialogue(camId: number) {
    const camForCredentialsEntry = this.camForCredentialsEntry() !== camId ? camId : -1
    this.allOff();
    this.camForCredentialsEntry.set(camForCredentialsEntry);
  }

  toggleOnvifPasswordDialogue() {
    const showOnvifCredentialsForm = !this.showOnvifCredentialsForm;
    this.allOff();
    this.showOnvifCredentialsForm = showOnvifCredentialsForm;
  }

  toggleAddCameraOnvifUriDialogue() {
    const showAddCameraDialogue = !this.showAddCameraDialogue();
    this.allOff();
    this.showAddCameraDialogue.set(showAddCameraDialogue);
  }

  toggleRecordingSetupDialogue(camId: string) {
    const camForRecordingSetup = this.camForRecordingSetup() !== camId ? camId : "";
    this.allOff();
    this.camForRecordingSetup.set(camForRecordingSetup);

    if (this.camForRecordingSetup() === camId)
      this.recordingSetupComponents().forEach((r) => {
        if (r.camKey() === camId)
          r.setupData();  // Reload recording setup component from main config data
      });
  }

  toggleCameraDeleteConfirm(key: string) {
    const showCameraDeleteConfirm = this.showCameraDeleteConfirm() !== key ? key : '';
    this.allOff();
    this.showCameraDeleteConfirm.set(showCameraDeleteConfirm);
  }

  toggleStreamDeleteConfirm($event: { cam: string; stream: string }) {
    const compoundKey = $event.cam + $event.stream;
    const showStreamDeleteConfirm = this.showStreamDeleteConfirm() !== compoundKey ? compoundKey : '';
    this.allOff();
    this.showStreamDeleteConfirm.set(showStreamDeleteConfirm);
  }

  startFindCameraDetails(onvifUrl: string) {
    this.gettingCameraDetails = true;
    this.cameraSvc.discoverCameraDetails(onvifUrl).subscribe({
      next: (result: { cam: Camera, failed: Map<string, string> }) => {
        if (result.failed.size == 1) {
          const fKey = result.failed.keys().next().value;
          if (this.failed === undefined)
            this.failed = result.failed;
          else if (fKey !== undefined && !this.failed.has(fKey)) {
            const fVal = result.failed.values().next().value;
            if (fVal !== undefined)
              this.failed.set(fKey, fVal);
          }
        }
        if (result.cam !== undefined) {
          this.cameras.set('camera' + (this.cameras.size + 1), result.cam);
          this.FixUpCameraData();
        }
        this.gettingCameraDetails = false;
      },
      error: reason => {
        this.reporting().errorMessage = reason;
        this.gettingCameraDetails = false;
      }
    });
  }

  deactivateConfirmed = false;
  newUri: string = '';

  canDeactivate(): CanDeactivateType {
    if (!this.dataHasChanged() && !this.anyInvalid())
      return true;
    else if (!this.deactivateConfirmed) {
      this.checkDeactivate.set(true);
      this.newUri = window.location.href;
    } else if (this.deactivateConfirmed) {
      this.deactivateConfirmed = false;
      this.checkDeactivate.set(false);
      return true;
    }
    return false;
  }

  confirmDeactivate($event: boolean) {
    this.checkDeactivate .set(false);
    this.deactivateConfirmed = $event;
    if (this.deactivateConfirmed)
      window.location.href = this.newUri;
  }

  ngOnInit(): void {
    // Set up the available streams/cameras for selection by the checkboxes
    this.cameraSvc.loadCameras().subscribe({
      next: cameras => {
        this.cameras = cameras;
        this.downloading.set(false);
        this.setUpTableFormControls();

        // this.savedDataHash = objectHash(this.cameras);
      },
      error:
        () => {
          this.createNew();
          this.reporting().errorMessage = new HttpErrorResponse({error: 'The configuration file is absent, empty or corrupt. Please set up the configuration for your cameras and save it.'});
          this.downloading.set(false);
        }
    });
    this.checkIfOnvifCredentialsPresent();
    this.isGuest = this.utils.isGuestAccount;

  }

  ngAfterViewInit(): void {
  }

  ngAfterViewChecked(): void {
    const scEr = this.scrollableContent();
    if (scEr !== undefined) {
      const sc: HTMLElement = scEr.nativeElement;
      this.utils.setScrollableContentStyle(sc);
    }
  }

  ngOnDestroy() {
  }

  streamDeleteButtonToolTip(cam: { value: Camera, key: string }, stream: string) {
    return cam.value.streams.size <= 1 ? 'Cannot delete last stream' : this.getStreamDeleteDisabledState(cam, stream) ? 'Cannot delete a stream used in recording' : 'Delete this stream';
  }

  protected readonly UtilsService = UtilsService;
}
