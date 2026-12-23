import {
  Component,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
  signal
} from '@angular/core';
import { FormBuilder, FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { EncryptedAttachmentPointer } from '../../../core/models/e2ee.model';
import { EncryptionService } from '../../../core/services/encryption.service';
import { DeleteMessageScope, Message, MessageAttachment } from '../../../features/chat/models/chat.model';
import { RelativeTimePipe } from '../../pipes/relative-time.pipe';
import { noWhitespaceValidator } from '../../utilities/validators';
import { AppButton } from '../app-button/app-button';
import { ValidationMessage } from '../validation-message/validation-message';

interface EditMessageForm {
  content: FormControl<string>;
}

@Component({
  selector: 'app-message-bubble',
  standalone: true,
  imports: [ReactiveFormsModule, RelativeTimePipe, AppButton, ValidationMessage],
  templateUrl: './message-bubble.html',
  styleUrl: './message-bubble.scss'
})
export class MessageBubble implements OnChanges {
  @Input({ required: true }) message!: Message;
  @Input() isOwn = false;
  @Input() recipientOnline = false;
  @Input() showSenderName = false;
  @Input() editing = false;
  @Input() savingEdit = false;
  @Input() menuOpen = false;
  @Input() selectionMode = false;
  @Input() selected = false;

  @Output() menuToggled = new EventEmitter<void>();
  @Output() menuClosed = new EventEmitter<void>();
  @Output() selectRequested = new EventEmitter<void>();
  @Output() selectionToggled = new EventEmitter<void>();
  @Output() editStarted = new EventEmitter<void>();
  @Output() editSaved = new EventEmitter<string>();
  @Output() editCancelled = new EventEmitter<void>();
  @Output() deleteRequested = new EventEmitter<DeleteMessageScope>();

  readonly editForm: FormGroup<EditMessageForm>;
  readonly decryptedAttachmentUrls = signal<Record<string, string>>({});

  constructor(
    private readonly fb: FormBuilder,
    private readonly encryption: EncryptionService
  ) {
    this.editForm = this.fb.nonNullable.group({
      content: ['', [Validators.required, noWhitespaceValidator(), Validators.maxLength(2000)]]
    });
  }

  get senderName(): string {
    if (typeof this.message.sender === 'string') {
      return 'User';
    }
    return this.message.sender.name;
  }

  get canEdit(): boolean {
    return (
      this.isOwn &&
      !this.message.deletedForEveryone &&
      !this.message.decryptionError &&
      !this.message.pending &&
      this.message.content.trim().length > 0
    );
  }

  get canDeleteForEveryone(): boolean {
    return this.isOwn && !this.message.deletedForEveryone && !this.message.pending;
  }

  get isSaveDisabled(): boolean {
    const trimmed = this.editForm.controls.content.value.trim();
    return this.savingEdit || this.editForm.invalid || trimmed === this.message.content;
  }

  toggleMenu(event: MouseEvent): void {
    event.stopPropagation();
    this.menuToggled.emit();
  }

  onRowClick(): void {
    if (this.selectionMode) {
      this.selectionToggled.emit();
    }
  }

  onSelectOption(): void {
    this.menuClosed.emit();
    this.selectRequested.emit();
  }

  onSelectEdit(): void {
    this.menuClosed.emit();
    this.editStarted.emit();
  }

  onSelectDelete(scope: DeleteMessageScope): void {
    this.menuClosed.emit();
    this.deleteRequested.emit(scope);
  }

  resolveAttachmentUrl(item: MessageAttachment | EncryptedAttachmentPointer): string {
    if (item.fileKey && item.iv) {
      return this.decryptedAttachmentUrls()[item.url] ?? '';
    }
    return item.url;
  }

  formatFileSize(bytes: number): string {
    if (bytes < 1024) {
      return `${bytes} B`;
    }
    if (bytes < 1024 * 1024) {
      return `${(bytes / 1024).toFixed(1)} KB`;
    }
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['editing'] && this.editing) {
      this.menuClosed.emit();
      this.editForm.reset({ content: this.message.content });
    }
    if (changes['message']) {
      void this.hydrateEncryptedAttachments();
    }
  }

  onEditKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      this.submitEdit();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      this.editCancelled.emit();
    }
  }

  submitEdit(): void {
    if (this.editForm.invalid || this.savingEdit) {
      this.editForm.markAllAsTouched();
      return;
    }

    const trimmed = this.editForm.controls.content.value.trim();
    if (!trimmed || trimmed === this.message.content) {
      this.editCancelled.emit();
      return;
    }

    this.editSaved.emit(trimmed);
  }

  private async hydrateEncryptedAttachments(): Promise<void> {
    const attachments = this.message.attachments ?? [];
    for (const item of attachments) {
      if (!item.fileKey || !item.iv) {
        continue;
      }
      if (this.decryptedAttachmentUrls()[item.url]) {
        continue;
      }
      try {
        const objectUrl = await this.encryption.decryptAttachmentUrl(
          item as EncryptedAttachmentPointer
        );
        this.decryptedAttachmentUrls.update((mapState) => ({
          ...mapState,
          [item.url]: objectUrl
        }));
      } catch {
        // Leave attachment URL blank if decryption failed
      }
    }
  }
}
