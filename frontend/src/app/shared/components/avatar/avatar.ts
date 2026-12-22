import { Component, Input } from '@angular/core';
import { UserStatus } from '../../../core/models/user.model';
import { StatusIndicator } from '../status-indicator/status-indicator';

const AVATAR_COLORS = [
  '#4f46e5',
  '#0891b2',
  '#059669',
  '#d97706',
  '#dc2626',
  '#7c3aed',
  '#db2777'
];

@Component({
  selector: 'app-avatar',
  standalone: true,
  imports: [StatusIndicator],
  templateUrl: './avatar.html',
  styleUrl: './avatar.scss'
})
export class Avatar {
  @Input() name = '';
  @Input() src?: string;
  @Input() size: 'sm' | 'md' | 'lg' | 'xl' = 'md';
  @Input() status?: UserStatus;
  @Input() showStatus = false;

  get initials(): string {
    const clean = (this.name || '').trim();
    if (!clean) {
      return '?';
    }
    const parts = clean.split(/\s+/);
    if (parts.length === 1) {
      return parts[0].slice(0, 2).toUpperCase();
    }
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }

  get backgroundColor(): string {
    const seed = (this.name || 'user')
      .split('')
      .reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
    return AVATAR_COLORS[seed % AVATAR_COLORS.length];
  }
}
