import {
  Component,
  Input,
  OnChanges,
  OnDestroy,
  SimpleChanges,
  signal
} from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { Subscription } from 'rxjs';
import { ValidationMessage } from '../validation-message/validation-message';

@Component({
  selector: 'app-input',
  standalone: true,
  imports: [ReactiveFormsModule, ValidationMessage],
  templateUrl: './app-input.html',
  styleUrl: './app-input.scss'
})
export class AppInput implements OnChanges, OnDestroy {
  @Input({ required: true }) control!: FormControl;
  @Input() label = '';
  @Input() type: 'text' | 'email' | 'password' | 'search' | 'url' = 'text';
  @Input() placeholder = '';
  @Input() icon = '';
  @Input() fieldName = 'This field';
  @Input() autocomplete = 'off';
  @Input() hint = '';
  @Input() inputId = `app-input-${Math.random().toString(36).slice(2, 9)}`;
  @Input() customErrorMessages: Record<string, string> = {};

  readonly showPassword = signal(false);
  readonly isInvalid = signal(false);
  private eventsSub: Subscription | null = null;

  get resolvedType(): string {
    if (this.type === 'password') {
      return this.showPassword() ? 'text' : 'password';
    }
    return this.type;
  }

  togglePasswordVisibility(): void {
    this.showPassword.update((visible) => !visible);
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['control']) {
      this.eventsSub?.unsubscribe();
      this.syncInvalidState();
      this.eventsSub = this.control
        ? this.control.events.subscribe(() => this.syncInvalidState())
        : null;
    }
  }

  ngOnDestroy(): void {
    this.eventsSub?.unsubscribe();
  }

  private syncInvalidState(): void {
    this.isInvalid.set(
      Boolean(this.control && this.control.invalid && (this.control.touched || this.control.dirty))
    );
  }
}
