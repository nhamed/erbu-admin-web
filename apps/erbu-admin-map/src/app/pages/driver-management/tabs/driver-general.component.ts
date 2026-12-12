import { Component, ChangeDetectionStrategy, input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { MatDividerModule } from '@angular/material/divider';
import { DriverDetail } from '../driver-management.service';
import { ParisDatePipe } from '@erbu-admin-web/shared/ui';

@Component({
  selector: 'app-driver-general',
  standalone: true,
  imports: [CommonModule, ParisDatePipe, MatIconModule, MatDividerModule],
  templateUrl: './driver-general.component.html',
  styleUrl: './driver-tabs-shared.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DriverGeneralComponent {
  readonly driver = input.required<DriverDetail>();
}
