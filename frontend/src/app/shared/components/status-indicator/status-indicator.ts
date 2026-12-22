import { Component, Input } from '@angular/core';
import { UserStatus } from '../../../core/models/user.model';

@Component({
  selector: 'app-status-indicator',
  standalone: true,
  imports: [],
  templateUrl: './status-indicator.html',
  styleUrl: './status-indicator.scss'
})
export class StatusIndicator {
  @Input() status: UserStatus = 'offline';
  @Input() showLabel = false;
  @Input() size: 'sm' | 'md' | 'lg' = 'md';

  get statusLabel(): string {
    switch (this.status) {
      case 'online':
        return 'Online';
      case 'away':
        return 'Away';
      default:
        return 'Offline';
    }
  }
}
