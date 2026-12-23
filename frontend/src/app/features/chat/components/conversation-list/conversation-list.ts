import {
  Component,
  DestroyRef,
  EventEmitter,
  Input,
  OnInit,
  Output,
  Signal,
  computed,
  signal
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { of, switchMap } from 'rxjs';
import { User, UserStatus } from '../../../../core/models/user.model';
import { AuthStateService } from '../../../../core/services/auth-state.service';
import { ToastService } from '../../../../core/services/toast.service';
import { AppButton } from '../../../../shared/components/app-button/app-button';
import { AppInput } from '../../../../shared/components/app-input/app-input';
import { Avatar } from '../../../../shared/components/avatar/avatar';
import { EmptyState } from '../../../../shared/components/empty-state/empty-state';
import { Loader } from '../../../../shared/components/loader/loader';
import { Modal } from '../../../../shared/components/modal/modal';
import { ValidationMessage } from '../../../../shared/components/validation-message/validation-message';
import { RelativeTimePipe } from '../../../../shared/pipes/relative-time.pipe';
import { noWhitespaceValidator } from '../../../../shared/utilities/validators';
import { UserApiService } from '../../../users/services/user-api.service';
import { UserStateService } from '../../../users/stores/user-state.service';
import { Conversation } from '../../models/chat.model';
import { ChatApiService } from '../../services/chat-api.service';
import { ChatStateService } from '../../stores/chat-state.service';

interface ConversationSearchForm {
  query: FormControl<string>;
}

interface CreateGroupForm {
  name: FormControl<string>;
  description: FormControl<string>;
  icon: FormControl<string>;
  memberSearch: FormControl<string>;
}

const MAX_ICON_BYTES = 5 * 1024 * 1024;
const ALLOWED_ICON_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

@Component({
  selector: 'app-conversation-list',
  standalone: true,
  imports: [
    ReactiveFormsModule,
    RouterLink,
    AppInput,
    AppButton,
    Avatar,
    Loader,
    EmptyState,
    Modal,
    ValidationMessage,
    RelativeTimePipe
  ],
  templateUrl: './conversation-list.html',
  styleUrl: './conversation-list.scss'
})
export class ConversationList implements OnInit {
  @Input() activeConversationId: string | null = null;
  @Output() conversationSelected = new EventEmitter<Conversation>();
  @Output() conversationDeleteRequested = new EventEmitter<Conversation>();

  readonly conversations: Signal<Conversation[]>;
  readonly loading: Signal<boolean>;
  readonly allOtherUsers: Signal<User[]>;
  readonly searchForm: FormGroup<ConversationSearchForm>;
  readonly groupForm: FormGroup<CreateGroupForm>;

  readonly groupModalOpen = signal(false);
  readonly memberSearchQuery = signal('');
  readonly selectedMemberIds = signal<Set<string>>(new Set());
  readonly pendingIconFile = signal<File | null>(null);
  readonly pendingIconPreview = signal<string | undefined>(undefined);
  readonly creatingGroup = signal(false);
  readonly filteredGroupCandidates: Signal<User[]>;

  constructor(
    private readonly fb: FormBuilder,
    private readonly authState: AuthStateService,
    private readonly chatApi: ChatApiService,
    private readonly chatState: ChatStateService,
    private readonly userApi: UserApiService,
    private readonly userState: UserStateService,
    private readonly toast: ToastService,
    private readonly destroyRef: DestroyRef
  ) {
    this.conversations = this.chatState.filteredConversations;
    this.loading = this.chatState.loadingConversations;
    this.allOtherUsers = this.userState.otherUsers;

    this.searchForm = this.fb.nonNullable.group({
      query: [this.chatState.conversationSearch()]
    });

    this.groupForm = this.fb.nonNullable.group({
      name: [
        '',
        [Validators.required, Validators.minLength(2), Validators.maxLength(80), noWhitespaceValidator()]
      ],
      description: ['', [Validators.maxLength(240)]],
      icon: ['', [Validators.maxLength(500)]],
      memberSearch: ['']
    });

    this.filteredGroupCandidates = computed<User[]>(() => {
      const q = this.memberSearchQuery().trim().toLowerCase();
      const users = this.allOtherUsers();
      if (!q) {
        return users;
      }
      return users.filter(
        (u) => u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q)
      );
    });
  }

  ngOnInit(): void {
    this.searchForm.controls.query.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((value) => {
        this.chatState.setConversationSearch(value);
      });

    this.groupForm.controls.memberSearch.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((value) => {
        this.memberSearchQuery.set(value);
      });
  }

  get canCreateGroup(): boolean {
    return (
      this.groupForm.valid &&
      this.selectedMemberIds().size > 0 &&
      !this.creatingGroup()
    );
  }

  get previewGroupIcon(): string | undefined {
    return this.pendingIconPreview() || this.groupForm.controls.icon.value.trim() || undefined;
  }

  getTitle(conversation: Conversation): string {
    return this.chatState.getConversationTitle(conversation);
  }

  getOtherAvatar(conversation: Conversation): string | undefined {
    if (conversation.isGroup) {
      return conversation.icon || undefined;
    }
    return this.chatState.getOtherParticipant(conversation)?.avatar;
  }

  getOtherStatus(conversation: Conversation): UserStatus {
    return this.chatState.getOtherParticipant(conversation)?.status ?? 'offline';
  }

  canShowActivityStatus(conversation: Conversation): boolean {
    return this.userState.canViewActivityStatus(this.chatState.getOtherParticipant(conversation));
  }

  getLastMessagePreview(conversation: Conversation): string {
    const last = conversation.lastMessage;
    if (!last) {
      return conversation.isGroup ? 'Group created · Say hello!' : 'No messages yet';
    }
    if (last.decryptionError) {
      return 'Encrypted message';
    }

    let body = '';
    if (last.content) {
      body = last.content;
    } else {
      const firstAttachment = last.attachments?.[0];
      if (!firstAttachment) {
        return 'No messages yet';
      }
      switch (firstAttachment.type) {
        case 'image':
          body = 'Photo';
          break;
        case 'video':
          body = 'Video';
          break;
        default:
          body = firstAttachment.name || 'Document';
      }
    }

    if (conversation.isGroup && !last.deletedForEveryone) {
      const senderId = this.chatState.getSenderId(last);
      const senderLabel =
        senderId === this.authState.currentUserId()
          ? 'You'
          : typeof last.sender !== 'string'
            ? last.sender.name
            : 'Member';
      return `${senderLabel}: ${body}`;
    }

    return body;
  }

  selectConversation(conversation: Conversation): void {
    this.conversationSelected.emit(conversation);
  }

  requestDeleteConversation(event: MouseEvent, conversation: Conversation): void {
    event.stopPropagation();
    this.conversationDeleteRequested.emit(conversation);
  }

  openGroupModal(): void {
    this.clearPendingIcon();
    this.groupForm.reset({ name: '', description: '', icon: '', memberSearch: '' });
    this.memberSearchQuery.set('');
    this.selectedMemberIds.set(new Set());
    this.groupModalOpen.set(true);

    if (this.allOtherUsers().length === 0) {
      this.userApi.getUsers().pipe(takeUntilDestroyed(this.destroyRef)).subscribe();
    }
  }

  closeGroupModal(): void {
    this.clearPendingIcon();
    this.groupModalOpen.set(false);
    this.selectedMemberIds.set(new Set());
  }

  onGroupIconSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';

    if (!file) {
      return;
    }
    if (!ALLOWED_ICON_TYPES.includes(file.type)) {
      this.toast.error('Please choose a JPG, PNG, WebP, or GIF image.');
      return;
    }
    if (file.size > MAX_ICON_BYTES) {
      this.toast.error('Group icon must be 5 MB or smaller.');
      return;
    }

    this.clearPendingIcon();
    this.pendingIconFile.set(file);
    this.pendingIconPreview.set(URL.createObjectURL(file));
  }

  toggleGroupMember(userId: string): void {
    this.selectedMemberIds.update((current) => {
      const next = new Set(current);
      if (next.has(userId)) {
        next.delete(userId);
      } else {
        next.add(userId);
      }
      return next;
    });
  }

  submitCreateGroup(): void {
    if (!this.canCreateGroup) {
      this.groupForm.markAllAsTouched();
      return;
    }

    const raw = this.groupForm.getRawValue();
    const participantIds = Array.from(this.selectedMemberIds());
    const iconFile = this.pendingIconFile();
    this.creatingGroup.set(true);

    this.chatApi
      .createGroupConversation(raw.name, participantIds, raw.description, raw.icon)
      .pipe(
        switchMap((group) =>
          iconFile ? this.chatApi.uploadGroupIcon(group.id, iconFile) : of(group)
        ),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe({
        next: (group) => {
          this.creatingGroup.set(false);
          this.closeGroupModal();
          this.conversationSelected.emit(group);
        },
        error: () => {
          this.creatingGroup.set(false);
        }
      });
  }

  private clearPendingIcon(): void {
    const existing = this.pendingIconPreview();
    if (existing) {
      URL.revokeObjectURL(existing);
    }
    this.pendingIconFile.set(null);
    this.pendingIconPreview.set(undefined);
  }
}
