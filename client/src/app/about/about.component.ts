import {Component, OnInit, Signal, viewChild, ChangeDetectionStrategy, signal} from '@angular/core';
import {UtilsService, Version} from "../shared/utils.service";
import {ReportingComponent} from "../reporting/reporting.component";
import {BaseUrl} from "../shared/BaseUrl/BaseUrl";
import {SharedModule} from "../shared/shared.module";
import {SharedAngularMaterialModule} from "../shared/shared-angular-material/shared-angular-material.module";
import {HttpErrorResponse} from "@angular/common/http";
import {NgOptimizedImage} from "@angular/common";
import {toSignal} from "@angular/core/rxjs-interop";


@Component({
  selector: 'app-about',
  templateUrl: './about.component.html',
  styleUrls: ['./about.component.scss'],
  imports: [SharedModule, SharedAngularMaterialModule, NgOptimizedImage]
})
export class AboutComponent implements OnInit {
  errorReporting: Signal<ReportingComponent> = viewChild.required(ReportingComponent);
  version = signal<string>("Unknown");
  openSourceInfo = signal<string>("Loading...");

  constructor(private utils: UtilsService, private _baseUrl: BaseUrl) {
  }

  getOnvifUrl() {
    return this._baseUrl.getLink('assets/images', 'onvif.png')
  }

  ngOnInit(): void {
    this.utils.getVersion().subscribe({
      next: (version: Version) => {
        this.version.set(version.version);
      },
      error:
        (reason: HttpErrorResponse) => {
          this.errorReporting().errorMessage = reason;
        }
    });
    this.utils.getOpenSourceInfo().subscribe({
        next: (info: string) => {
          this.openSourceInfo.set(info);
        },
        error: reason => {
          this.errorReporting().errorMessage = reason;
        }
      }
    );
  }
}
