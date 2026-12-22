import {
  Component,
  DestroyRef,
  EventEmitter,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  SimpleChanges
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { AppButton } from '../../../../shared/components/app-button/app-button';
import { ValidationMessage } from '../../../../shared/components/validation-message/validation-message';
import { noWhitespaceValidator } from '../../../../shared/utilities/validators';

interface MessageForm {
  content: FormControl<string>;
}

@Component({
  selector: 'app-message-input',
  standalone: true,
  imports: [ReactiveFormsModule, AppButton, ValidationMessage],
  templateUrl: './message-input.html',
  styleUrl: './message-input.scss'
})
export class MessageInput implements OnChanges, OnDestroy {
  @Input() conversationId: string | null = null;
  @Input() disabled = false;
  @Input() sending = false;

  @Output() messageSubmitted = new EventEmitter<string>();
  @Output() typingChanged = new EventEmitter<boolean>();

  readonly messageForm: FormGroup<MessageForm>;

  private isTyping = false;
  private typingTimeoutId: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly fb: FormBuilder,
    private readonly destroyRef: DestroyRef
  ) {
    this.messageForm = this.fb.nonNullable.group({
      content: ['', [Validators.required, noWhitespaceValidator(), Validators.maxLength(2000)]]
    });

    this.messageForm.controls.content.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((value) => {
        if (!this.conversationId) {
          return;
        }
        const hasText = value.trim().length > 0;
        if (hasText && !this.isTyping) {
          this.isTyping = true;
          this.typingChanged.emit(true);
        }
        this.resetTypingTimer();
        if (!hasText && this.isTyping) {
          this.stopTyping();
        }
      });
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['conversationId']) {
      this.stopTyping();
      this.messageForm.reset({ content: '' });
    }
  }

  ngOnDestroy(): void {
    this.stopTyping();
  }

  onKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      this.onSubmit();
    }
  }

  onSubmit(): void {
    if (this.disabled || this.sending) {
      return;
    }

    if (this.messageForm.invalid) {
      this.messageForm.markAllAsTouched();
      return;
    }

    const content = this.messageForm.controls.content.value.trim();
    if (!content) {
      return;
    }

    this.stopTyping();
    this.messageSubmitted.emit(content);
    this.messageForm.reset({ content: '' });
  }

  private resetTypingTimer(): void {
    if (this.typingTimeoutId) {
      clearTimeout(this.typingTimeoutId);
    }
    this.typingTimeoutId = setTimeout(() => this.stopTyping(), 1800);
  }

  private stopTyping(): void {
    if (this.typingTimeoutId) {
      clearTimeout(this.typingTimeoutId);
      this.typingTimeoutId = null;
    }
    if (this.isTyping) {
      this.isTyping = false;
      this.typingChanged.emit(false);
    }
  }
}
