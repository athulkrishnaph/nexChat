import { Component, EventEmitter, Input, Output } from '@angular/core';
import { AppButton } from '../app-button/app-button';

@Component({
  selector: 'app-empty-state',
  standalone: true,
  imports: [AppButton],
  templateUrl: './empty-state.html',
  styleUrl: './empty-state.scss'
})
export class EmptyState {
  @Input() icon = 'fa-regular fa-comments';
  @Input() title = 'Nothing here yet';
  @Input() description = '';
  @Input() actionLabel = '';
  @Input() actionIcon = '';

  @Output() actionClick = new EventEmitter<void>();
}
