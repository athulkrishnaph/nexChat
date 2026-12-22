import {
  Component,
  DestroyRef,
  EventEmitter,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  SimpleChanges,
  signal
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ToastService } from '../../../../core/services/toast.service';
import { AppButton } from '../../../../shared/components/app-button/app-button';
import { ValidationMessage } from '../../../../shared/components/validation-message/validation-message';
import { noWhitespaceValidator } from '../../../../shared/utilities/validators';

interface MessageForm {
  content: FormControl<string>;
}

export interface MediaMessageSubmit {
  files: File[];
  content: string;
}

const MAX_FILES_PER_MESSAGE = 5;
const MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024;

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
  @Output() mediaSubmitted = new EventEmitter<MediaMessageSubmit>();
  @Output() typingChanged = new EventEmitter<boolean>();

  readonly messageForm: FormGroup<MessageForm>;
  readonly selectedFiles = signal<File[]>([]);

  private isTyping = false;
  private typingTimeoutId: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly fb: FormBuilder,
    private readonly toast: ToastService,
    private readonly destroyRef: DestroyRef
  ) {
    this.messageForm = this.fb.nonNullable.group({
      content: ['', [noWhitespaceValidator(), Validators.maxLength(2000)]]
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

  get canSend(): boolean {
    if (this.disabled || this.sending || this.messageForm.invalid) {
      return false;
    }
    const hasText = this.messageForm.controls.content.value.trim().length > 0;
    return hasText || this.selectedFiles().length > 0;
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['conversationId']) {
      this.stopTyping();
      this.selectedFiles.set([]);
      this.messageForm.reset({ content: '' });
    }
  }

  ngOnDestroy(): void {
    this.stopTyping();
  }

  onFilesSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    input.value = '';

    if (files.length === 0) {
      return;
    }

    const current = [...this.selectedFiles()];
    for (const file of files) {
      if (current.length >= MAX_FILES_PER_MESSAGE) {
        this.toast.warning(`You can attach up to ${MAX_FILES_PER_MESSAGE} files per message.`);
        break;
      }
      if (file.size > MAX_FILE_SIZE_BYTES) {
        this.toast.error(`"${file.name}" exceeds the 25 MB limit.`);
        continue;
      }
      current.push(file);
    }

    this.selectedFiles.set(current);
  }

  removeFile(index: number): void {
    this.selectedFiles.update((list) => list.filter((_, i) => i !== index));
  }

  getFileIcon(file: File): string {
    if (file.type.startsWith('image/')) {
      return 'fa-regular fa-image text-primary';
    }
    if (file.type.startsWith('video/')) {
      return 'fa-solid fa-film text-danger';
    }
    return 'fa-regular fa-file-lines text-secondary';
  }

  formatBytes(bytes: number): string {
    if (bytes < 1024) {
      return `${bytes} B`;
    }
    if (bytes < 1024 * 1024) {
      return `${(bytes / 1024).toFixed(1)} KB`;
    }
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  onKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      this.onSubmit();
    }
  }

  onSubmit(): void {
    if (!this.canSend) {
      this.messageForm.markAllAsTouched();
      return;
    }

    const content = this.messageForm.controls.content.value.trim();
    const files = this.selectedFiles();

    this.stopTyping();

    if (files.length > 0) {
      this.mediaSubmitted.emit({ files, content });
      this.selectedFiles.set([]);
      this.messageForm.reset({ content: '' });
      return;
    }

    if (!content) {
      return;
    }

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
