import { Component, EventEmitter, Input, Output } from '@angular/core';
import { AppButton } from '../app-button/app-button';
import { Modal } from '../modal/modal';

@Component({
  selector: 'app-confirmation-dialog',
  standalone: true,
  imports: [Modal, AppButton],
  templateUrl: './confirmation-dialog.html',
  styleUrl: './confirmation-dialog.scss'
})
export class ConfirmationDialog {
  @Input() open = false;
  @Input() title = 'Confirm Action';
  @Input() message = 'Are you sure you want to continue?';
  @Input() confirmLabel = 'Confirm';
  @Input() cancelLabel = 'Cancel';
  @Input() confirmVariant: 'primary' | 'danger' = 'danger';
  @Input() loading = false;

  @Output() confirmed = new EventEmitter<void>();
  @Output() cancelled = new EventEmitter<void>();
}
