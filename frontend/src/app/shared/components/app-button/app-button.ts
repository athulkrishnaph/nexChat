import { Component, EventEmitter, Input, Output } from '@angular/core';

export type AppButtonVariant =
  | 'primary'
  | 'secondary'
  | 'outline-primary'
  | 'outline-secondary'
  | 'danger'
  | 'light';

@Component({
  selector: 'app-button',
  standalone: true,
  imports: [],
  templateUrl: './app-button.html',
  styleUrl: './app-button.scss'
})
export class AppButton {
  @Input() label = '';
  @Input() type: 'button' | 'submit' | 'reset' = 'button';
  @Input() variant: AppButtonVariant = 'primary';
  @Input() size: 'sm' | 'md' | 'lg' = 'md';
  @Input() icon = '';
  @Input() loading = false;
  @Input() disabled = false;
  @Input() fullWidth = false;
  @Input() hideLabelOnMobile = false;

  @Output() clicked = new EventEmitter<MouseEvent>();

  get buttonClasses(): string {
    const sizeClass = this.size === 'md' ? '' : `btn-${this.size}`;
    const widthClass = this.fullWidth ? 'w-100' : '';
    return `btn btn-${this.variant} ${sizeClass} ${widthClass} app-btn`.trim();
  }

  onClick(event: MouseEvent): void {
    if (!this.disabled && !this.loading) {
      this.clicked.emit(event);
    }
  }
}
