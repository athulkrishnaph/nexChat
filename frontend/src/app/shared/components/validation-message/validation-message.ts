import {
  Component,
  Input,
  OnChanges,
  OnDestroy,
  SimpleChanges,
  computed,
  signal
} from '@angular/core';
import { AbstractControl } from '@angular/forms';
import { Subscription } from 'rxjs';

@Component({
  selector: 'app-validation-message',
  standalone: true,
  imports: [],
  templateUrl: './validation-message.html',
  styleUrl: './validation-message.scss'
})
export class ValidationMessage implements OnChanges, OnDestroy {
  @Input() control: AbstractControl | null = null;
  @Input() fieldName = 'This field';
  @Input() customMessages: Record<string, string> = {};

  private readonly tick = signal(0);
  private eventsSub: Subscription | null = null;

  readonly errorMessage = computed<string | null>(() => {
    this.tick();
    const control = this.control;
    if (!control || !control.errors || (!control.touched && !control.dirty)) {
      return null;
    }

    const firstKey = Object.keys(control.errors)[0];
    if (!firstKey) {
      return null;
    }

    if (this.customMessages[firstKey]) {
      return this.customMessages[firstKey];
    }

    switch (firstKey) {
      case 'required':
        return `${this.fieldName} is required.`;
      case 'email':
        return 'Please enter a valid email address.';
      case 'minlength': {
        const requiredLength = (control.errors['minlength'] as { requiredLength: number }).requiredLength;
        return `${this.fieldName} must be at least ${requiredLength} characters.`;
      }
      case 'maxlength': {
        const requiredLength = (control.errors['maxlength'] as { requiredLength: number }).requiredLength;
        return `${this.fieldName} cannot exceed ${requiredLength} characters.`;
      }
      case 'whitespace':
        return `${this.fieldName} cannot be empty or whitespace only.`;
      case 'passwordMismatch':
        return 'Passwords do not match.';
      default:
        return `${this.fieldName} is invalid.`;
    }
  });

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['control']) {
      this.eventsSub?.unsubscribe();
      this.eventsSub = this.control
        ? this.control.events.subscribe(() => this.tick.update((v) => v + 1))
        : null;
      this.tick.update((v) => v + 1);
    }
  }

  ngOnDestroy(): void {
    this.eventsSub?.unsubscribe();
  }
}
