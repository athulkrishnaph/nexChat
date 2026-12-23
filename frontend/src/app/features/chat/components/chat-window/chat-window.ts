import {
  Component,
  DestroyRef,
  ElementRef,
  EventEmitter,
  HostListener,
  Output,
  Signal,
  ViewChild,
  computed,
  effect,
  signal
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { IdentityMismatchAlert, SafetyNumberInfo } from '../../../../core/models/e2ee.model';
import { User } from '../../../../core/models/user.model';
import { AuthStateService } from '../../../../core/services/auth-state.service';
import { EncryptionService } from '../../../../core/services/encryption.service';
import { E2eeKeyStatus, KeyManagementService } from '../../../../core/services/key-management.service';
import { ToastService } from '../../../../core/services/toast.service';
import { AppButton } from '../../../../shared/components/app-button/app-button';
import { AppInput } from '../../../../shared/components/app-input/app-input';
import { Avatar } from '../../../../shared/components/avatar/avatar';
import { ConfirmationDialog } from '../../../../shared/components/confirmation-dialog/confirmation-dialog';
import { EmptyState } from '../../../../shared/components/empty-state/empty-state';
import { Loader } from '../../../../shared/components/loader/loader';
import { MessageBubble } from '../../../../shared/components/message-bubble/message-bubble';
import { Modal } from '../../../../shared/components/modal/modal';
import { StatusIndicator } from '../../../../shared/components/status-indicator/status-indicator';
import { ValidationMessage } from '../../../../shared/components/validation-message/validation-message';
import { RelativeTimePipe } from '../../../../shared/pipes/relative-time.pipe';
import { noWhitespaceValidator } from '../../../../shared/utilities/validators';
import { UserApiService } from '../../../users/services/user-api.service';
import { UserStateService } from '../../../users/stores/user-state.service';
import { Conversation, DeleteMessageScope, Message } from '../../models/chat.model';
import { ChatApiService } from '../../services/chat-api.service';
import { ChatSocketService } from '../../services/chat-socket.service';
import { ChatStateService } from '../../stores/chat-state.service';
import { MediaMessageSubmit, MessageInput } from '../message-input/message-input';

interface PendingMessageDelete {
  messageIds: string[];
  scope: DeleteMessageScope;
}

interface ForwardSearchForm {
  query: FormControl<string>;
}

interface GroupEditForm {
  name: FormControl<string>;
  description: FormControl<string>;
  icon: FormControl<string>;
}

const MAX_GROUP_ICON_BYTES = 5 * 1024 * 1024;
const ALLOWED_GROUP_ICON_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

@Component({
  selector: 'app-chat-window',
  standalone: true,
  imports: [
    ReactiveFormsModule,
    AppButton,
    AppInput,
    Avatar,
    StatusIndicator,
    MessageBubble,
    MessageInput,
    Loader,
    EmptyState,
    Modal,
    ConfirmationDialog,
    ValidationMessage,
    RelativeTimePipe
  ],
  templateUrl: './chat-window.html',
  styleUrl: './chat-window.scss'
})
export class ChatWindow {
  @Output() backToList = new EventEmitter<void>();
  @Output() conversationDeleteRequested = new EventEmitter<Conversation>();
  @ViewChild('messagesViewport') private messagesViewport?: ElementRef<HTMLDivElement>;

  readonly activeConversation: Signal<Conversation | null>;
  readonly messages: Signal<Message[]>;
  readonly typingUsers: Signal<string[]>;
  readonly loadingMessages: Signal<boolean>;
  readonly sendingMessage: Signal<boolean>;
  readonly mutatingMessage: Signal<boolean>;
  readonly socketConnected: Signal<boolean>;
  readonly currentUserId: Signal<string>;
  readonly allOtherUsers: Signal<User[]>;
  readonly e2eeStatus: Signal<E2eeKeyStatus>;
  readonly identityMismatch: Signal<IdentityMismatchAlert | null>;

  readonly editingMessageId = signal<string | null>(null);
  readonly pendingDelete = signal<PendingMessageDelete | null>(null);
  readonly profileModalOpen = signal(false);
  readonly groupMembersModalOpen = signal(false);
  readonly savingGroupInfo = signal(false);
  readonly uploadingGroupIcon = signal(false);
  readonly addingMembers = signal(false);
  readonly addMemberSearchQuery = signal('');
  readonly addMemberIds = signal<Set<string>>(new Set());
  readonly busyMemberId = signal<string | null>(null);
  readonly safetyModalOpen = signal(false);
  readonly loadingSafetyNumber = signal(false);
  readonly verifyingSafetyNumber = signal(false);
  readonly safetyNumberInfo = signal<SafetyNumberInfo | null>(null);
  readonly safetyPeerName = signal<string>('Contact');
  readonly safetyError = signal<string | null>(null);
  readonly acceptingIdentityChange = signal(false);

  // Single open dropdown & WhatsApp-style multi-select / forward state
  readonly openMenuMessageId = signal<string | null>(null);
  readonly selectionMode = signal(false);
  readonly selectedMessageIds = signal<Set<string>>(new Set());
  readonly forwardModalOpen = signal(false);
  readonly forwardSearchQuery = signal('');
  readonly forwardTargetUserIds = signal<Set<string>>(new Set());
  readonly forwardSearchForm: FormGroup<ForwardSearchForm>;
  readonly groupEditForm: FormGroup<GroupEditForm>;
  readonly addMemberSearchForm: FormGroup<ForwardSearchForm>;

  readonly selectedCount = computed(() => this.selectedMessageIds().size);

  readonly selectedMessages = computed<Message[]>(() => {
    const selected = this.selectedMessageIds();
    return this.messages().filter((m) => selected.has(m.id));
  });

  readonly canForwardSelected = computed(() =>
    this.selectedMessages().some((m) => !m.deletedForEveryone)
  );

  readonly canBulkDeleteForEveryone = computed(() => {
    const list = this.selectedMessages();
    const myId = this.currentUserId();
    return (
      list.length > 0 &&
      list.every(
        (m) => this.chatState.getSenderId(m) === myId && !m.deletedForEveryone && !m.pending
      )
    );
  });

  readonly forwardCandidates = computed<User[]>(() => {
    const q = this.forwardSearchQuery().trim().toLowerCase();
    const list = this.allOtherUsers();
    if (!q) {
      return list;
    }
    return list.filter(
      (u) => u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q)
    );
  });

  readonly isCurrentUserGroupCreator = computed<boolean>(() => {
    const conv = this.activeConversation();
    const myId = this.currentUserId();
    return Boolean(conv?.isGroup && conv.createdBy === myId);
  });

  readonly isCurrentUserGroupAdmin = computed<boolean>(() => {
    const conv = this.activeConversation();
    const myId = this.currentUserId();
    if (!conv?.isGroup) {
      return false;
    }
    return conv.createdBy === myId || (conv.admins ?? []).includes(myId);
  });

  readonly addMemberCandidates = computed<User[]>(() => {
    const conv = this.activeConversation();
    if (!conv?.isGroup) {
      return [];
    }
    const existingIds = new Set(conv.participants.map((p) => p.id));
    const q = this.addMemberSearchQuery().trim().toLowerCase();
    return this.allOtherUsers().filter((u) => {
      if (existingIds.has(u.id)) {
        return false;
      }
      if (!q) {
        return true;
      }
      return u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q);
    });
  });

  private lastConversationId: string | null = null;

  constructor(
    private readonly fb: FormBuilder,
    private readonly authState: AuthStateService,
    private readonly chatState: ChatStateService,
    private readonly userState: UserStateService,
    private readonly userApi: UserApiService,
    private readonly chatApi: ChatApiService,
    private readonly chatSocket: ChatSocketService,
    private readonly encryption: EncryptionService,
    private readonly keyManagement: KeyManagementService,
    private readonly toast: ToastService,
    private readonly destroyRef: DestroyRef
  ) {
    this.activeConversation = this.chatState.activeConversation;
    this.messages = this.chatState.activeMessages;
    this.typingUsers = this.chatState.activeTypingUsers;
    this.loadingMessages = this.chatState.loadingMessages;
    this.sendingMessage = this.chatState.sendingMessage;
    this.mutatingMessage = this.chatState.mutatingMessage;
    this.socketConnected = this.chatState.socketConnected;
    this.currentUserId = this.authState.currentUserId;
    this.allOtherUsers = this.userState.otherUsers;
    this.e2eeStatus = this.keyManagement.keyStatus;
    this.identityMismatch = this.keyManagement.identityMismatch;

    this.forwardSearchForm = this.fb.nonNullable.group({
      query: ['']
    });

    this.groupEditForm = this.fb.nonNullable.group({
      name: [
        '',
        [Validators.required, Validators.minLength(2), Validators.maxLength(80), noWhitespaceValidator()]
      ],
      description: ['', [Validators.maxLength(240)]],
      icon: ['', [Validators.maxLength(500)]]
    });

    this.addMemberSearchForm = this.fb.nonNullable.group({
      query: ['']
    });

    this.forwardSearchForm.controls.query.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((value) => this.forwardSearchQuery.set(value));

    this.addMemberSearchForm.controls.query.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((value) => this.addMemberSearchQuery.set(value));

    effect(() => {
      const convId = this.activeConversation()?.id ?? null;
      if (convId !== this.lastConversationId) {
        this.lastConversationId = convId;
        this.openMenuMessageId.set(null);
        this.exitSelectionMode();
      }
      this.messages();
      this.typingUsers();
      queueMicrotask(() => this.scrollToBottom());
    });
  }

  get deleteDialogTitle(): string {
    return this.pendingDelete()?.scope === 'everyone' ? 'Delete for Everyone' : 'Delete Messages';
  }

  get deleteDialogMessage(): string {
    const pending = this.pendingDelete();
    const count = pending?.messageIds.length ?? 0;
    const noun = count === 1 ? 'this message' : `${count} selected messages`;
    return pending?.scope === 'everyone'
      ? `Delete ${noun} for everyone in the conversation? This action cannot be undone.`
      : `Delete ${noun} from your view? Other participants will still see them.`;
  }

  @HostListener('document:click')
  onDocumentClick(): void {
    if (this.openMenuMessageId()) {
      this.openMenuMessageId.set(null);
    }
  }

  @HostListener('document:keydown.escape')
  onEscapeKey(): void {
    if (this.openMenuMessageId()) {
      this.openMenuMessageId.set(null);
    }
  }

  getConversationTitle(conversation: Conversation): string {
    return this.chatState.getConversationTitle(conversation);
  }

  getOtherParticipant(conversation: Conversation): User | null {
    return this.chatState.getOtherParticipant(conversation);
  }

  canShowActivityStatus(user: User | null | undefined): boolean {
    return this.userState.canViewActivityStatus(user);
  }

  isRecipientOnline(conversation: Conversation): boolean {
    const onlineIds = this.userState.onlineUserIds();
    const myId = this.currentUserId();
    return conversation.participants.some((p) => p.id !== myId && onlineIds.has(p.id));
  }

  isOwnMessage(message: Message): boolean {
    return this.chatState.getSenderId(message) === this.currentUserId();
  }

  onToggleMenu(messageId: string): void {
    this.openMenuMessageId.update((current) => (current === messageId ? null : messageId));
  }

  onCloseMenu(): void {
    this.openMenuMessageId.set(null);
  }

  onStartSelection(message: Message): void {
    this.openMenuMessageId.set(null);
    this.editingMessageId.set(null);
    this.selectionMode.set(true);
    this.selectedMessageIds.set(new Set([message.id]));
  }

  onToggleMessageSelection(messageId: string): void {
    this.selectedMessageIds.update((current) => {
      const next = new Set(current);
      if (next.has(messageId)) {
        next.delete(messageId);
      } else {
        next.add(messageId);
      }
      return next;
    });
  }

  exitSelectionMode(): void {
    this.selectionMode.set(false);
    this.selectedMessageIds.set(new Set());
  }

  openProfileModal(): void {
    this.profileModalOpen.set(true);
  }

  closeProfileModal(): void {
    this.profileModalOpen.set(false);
  }

  openGroupMembersModal(): void {
    const conv = this.activeConversation();
    if (!conv?.isGroup) {
      return;
    }

    this.groupEditForm.reset({
      name: conv.name ?? '',
      description: conv.description ?? '',
      icon: conv.icon ?? ''
    });
    this.addMemberSearchForm.reset({ query: '' });
    this.addMemberSearchQuery.set('');
    this.addMemberIds.set(new Set());
    this.groupMembersModalOpen.set(true);

    if (this.allOtherUsers().length === 0) {
      this.userApi.getUsers().pipe(takeUntilDestroyed(this.destroyRef)).subscribe();
    }
  }

  closeGroupMembersModal(): void {
    this.groupMembersModalOpen.set(false);
    this.addMemberIds.set(new Set());
  }

  isMemberCreator(userId: string): boolean {
    const conv = this.activeConversation();
    return Boolean(conv?.isGroup && conv.createdBy === userId);
  }

  isMemberAdmin(userId: string): boolean {
    const conv = this.activeConversation();
    if (!conv?.isGroup) {
      return false;
    }
    return conv.createdBy === userId || (conv.admins ?? []).includes(userId);
  }

  canToggleAdmin(userId: string): boolean {
    const conv = this.activeConversation();
    return Boolean(
      this.isCurrentUserGroupCreator() && conv?.createdBy && userId !== conv.createdBy
    );
  }

  canRemoveMember(userId: string): boolean {
    if (!this.isCurrentUserGroupAdmin() || userId === this.currentUserId()) {
      return false;
    }
    if (this.isMemberCreator(userId)) {
      return false;
    }
    return this.isCurrentUserGroupCreator() || !this.isMemberAdmin(userId);
  }

  saveGroupInfo(): void {
    const conv = this.activeConversation();
    if (!conv?.isGroup || !this.isCurrentUserGroupAdmin() || this.groupEditForm.invalid) {
      this.groupEditForm.markAllAsTouched();
      return;
    }

    const raw = this.groupEditForm.getRawValue();
    this.savingGroupInfo.set(true);
    this.chatApi
      .updateGroupInfo(conv.id, {
        name: raw.name.trim(),
        description: raw.description.trim(),
        icon: raw.icon.trim()
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.savingGroupInfo.set(false);
          this.groupEditForm.markAsPristine();
        },
        error: () => {
          this.savingGroupInfo.set(false);
        }
      });
  }

  onGroupIconSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';

    const conv = this.activeConversation();
    if (!file || !conv?.isGroup || !this.isCurrentUserGroupAdmin()) {
      return;
    }
    if (!ALLOWED_GROUP_ICON_TYPES.includes(file.type)) {
      this.toast.error('Please choose a JPG, PNG, WebP, or GIF image.');
      return;
    }
    if (file.size > MAX_GROUP_ICON_BYTES) {
      this.toast.error('Group icon must be 5 MB or smaller.');
      return;
    }

    this.uploadingGroupIcon.set(true);
    this.chatApi
      .uploadGroupIcon(conv.id, file)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (updated) => {
          this.uploadingGroupIcon.set(false);
          this.groupEditForm.controls.icon.setValue(updated.icon ?? '');
          this.groupEditForm.controls.icon.markAsPristine();
        },
        error: () => {
          this.uploadingGroupIcon.set(false);
        }
      });
  }

  toggleAddMember(userId: string): void {
    this.addMemberIds.update((current) => {
      const next = new Set(current);
      if (next.has(userId)) {
        next.delete(userId);
      } else {
        next.add(userId);
      }
      return next;
    });
  }

  submitAddMembers(): void {
    const conv = this.activeConversation();
    const memberIds = Array.from(this.addMemberIds());
    if (!conv?.isGroup || !this.isCurrentUserGroupAdmin() || memberIds.length === 0) {
      return;
    }

    this.addingMembers.set(true);
    this.chatApi
      .addGroupMembers(conv.id, memberIds)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.addingMembers.set(false);
          this.addMemberIds.set(new Set());
          this.addMemberSearchForm.reset({ query: '' });
          this.addMemberSearchQuery.set('');
        },
        error: () => {
          this.addingMembers.set(false);
        }
      });
  }

  removeGroupMember(memberId: string): void {
    const conv = this.activeConversation();
    if (!conv?.isGroup || !this.canRemoveMember(memberId) || this.busyMemberId()) {
      return;
    }

    this.busyMemberId.set(memberId);
    this.chatApi
      .removeGroupMember(conv.id, memberId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.busyMemberId.set(null);
        },
        error: () => {
          this.busyMemberId.set(null);
        }
      });
  }

  toggleMemberAdmin(memberId: string): void {
    const conv = this.activeConversation();
    if (!conv?.isGroup || !this.canToggleAdmin(memberId) || this.busyMemberId()) {
      return;
    }

    const nextAdminState = !this.isMemberAdmin(memberId);
    this.busyMemberId.set(memberId);
    this.chatApi
      .updateGroupAdmin(conv.id, memberId, nextAdminState)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.busyMemberId.set(null);
        },
        error: () => {
          this.busyMemberId.set(null);
        }
      });
  }

  onSendMessage(content: string): void {
    const conv = this.activeConversation();
    if (!conv) {
      return;
    }

    this.chatApi
      .sendMessage(conv, content)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe();
  }

  onSendMedia(payload: MediaMessageSubmit): void {
    const conv = this.activeConversation();
    if (!conv) {
      return;
    }

    this.chatApi
      .sendMediaMessage(conv, payload.files, payload.content)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe();
  }

  onStartEdit(message: Message): void {
    this.openMenuMessageId.set(null);
    this.editingMessageId.set(message.id);
  }

  onCancelEdit(): void {
    this.editingMessageId.set(null);
  }

  onSaveEdit(message: Message, content: string): void {
    const conv = this.activeConversation();
    if (!conv) {
      return;
    }

    this.chatApi
      .editMessage(conv, message, content)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.editingMessageId.set(null);
        }
      });
  }

  async openSafetyNumberModal(peerUserId: string, peerName?: string): Promise<void> {
    this.safetyPeerName.set(peerName || 'Contact');
    this.safetyModalOpen.set(true);
    this.loadingSafetyNumber.set(true);
    this.safetyError.set(null);
    this.safetyNumberInfo.set(null);

    try {
      const info = await this.encryption.getSafetyNumber(peerUserId);
      this.safetyNumberInfo.set(info);
    } catch (err) {
      this.safetyError.set(
        err instanceof Error ? err.message : 'Unable to compute safety number for this contact.'
      );
    } finally {
      this.loadingSafetyNumber.set(false);
    }
  }

  closeSafetyNumberModal(): void {
    this.safetyModalOpen.set(false);
  }

  async markSafetyNumberVerified(): Promise<void> {
    const info = this.safetyNumberInfo();
    if (!info || this.verifyingSafetyNumber()) {
      return;
    }

    this.verifyingSafetyNumber.set(true);
    try {
      await this.encryption.confirmSafetyNumber(info);
      this.safetyNumberInfo.set({ ...info, trustState: 'VERIFIED' });
      this.toast.success('Contact encryption key marked as verified.');
    } catch (err) {
      this.toast.error(err instanceof Error ? err.message : 'Could not verify safety number.');
    } finally {
      this.verifyingSafetyNumber.set(false);
    }
  }

  async acceptChangedIdentityKey(peerUserId: string): Promise<void> {
    if (this.acceptingIdentityChange()) {
      return;
    }

    this.acceptingIdentityChange.set(true);
    try {
      await this.encryption.acceptIdentityRotation(peerUserId);
      this.toast.info('New identity key trusted. You can now resume encrypted chat.');
      const conv = this.activeConversation();
      if (conv) {
        this.chatApi.getMessages(conv.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe();
      }
    } catch (err) {
      this.toast.error(
        err instanceof Error ? err.message : 'Failed to accept rotated identity key.'
      );
    } finally {
      this.acceptingIdentityChange.set(false);
    }
  }

  onRequestDelete(message: Message, scope: DeleteMessageScope): void {
    this.openMenuMessageId.set(null);
    this.pendingDelete.set({ messageIds: [message.id], scope });
  }

  onRequestBulkDelete(scope: DeleteMessageScope): void {
    const ids = Array.from(this.selectedMessageIds());
    if (ids.length === 0) {
      return;
    }
    this.pendingDelete.set({ messageIds: ids, scope });
  }

  onCancelDelete(): void {
    this.pendingDelete.set(null);
  }

  onConfirmDelete(): void {
    const pending = this.pendingDelete();
    const conv = this.activeConversation();
    if (!pending || !conv) {
      return;
    }

    if (pending.messageIds.length === 1) {
      const messageId = pending.messageIds[0];
      this.chatApi
        .deleteMessage(conv.id, messageId, pending.scope)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: () => {
            if (this.editingMessageId() === messageId) {
              this.editingMessageId.set(null);
            }
            this.pendingDelete.set(null);
            this.exitSelectionMode();
          },
          error: () => {
            this.pendingDelete.set(null);
          }
        });
      return;
    }

    this.chatApi
      .bulkDeleteMessages(conv.id, pending.messageIds, pending.scope)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.pendingDelete.set(null);
          this.exitSelectionMode();
        },
        error: () => {
          this.pendingDelete.set(null);
        }
      });
  }

  openForwardModal(): void {
    if (!this.canForwardSelected()) {
      return;
    }
    this.forwardTargetUserIds.set(new Set());
    this.forwardSearchForm.reset({ query: '' });
    this.forwardSearchQuery.set('');
    this.forwardModalOpen.set(true);

    if (this.allOtherUsers().length === 0) {
      this.userApi.getUsers().pipe(takeUntilDestroyed(this.destroyRef)).subscribe();
    }
  }

  closeForwardModal(): void {
    this.forwardModalOpen.set(false);
    this.forwardTargetUserIds.set(new Set());
  }

  toggleForwardTarget(userId: string): void {
    this.forwardTargetUserIds.update((current) => {
      const next = new Set(current);
      if (next.has(userId)) {
        next.delete(userId);
      } else {
        next.add(userId);
      }
      return next;
    });
  }

  confirmForward(): void {
    const selected = this.selectedMessages().filter(
      (m) => !m.deletedForEveryone && !m.decryptionError
    );
    const targetUserIds = Array.from(this.forwardTargetUserIds());

    if (selected.length === 0 || targetUserIds.length === 0) {
      return;
    }

    this.chatApi
      .forwardMessages(selected, targetUserIds)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.closeForwardModal();
          this.exitSelectionMode();
        }
      });
  }

  onTypingChanged(isTyping: boolean): void {
    const conv = this.activeConversation();
    if (!conv) {
      return;
    }

    if (isTyping) {
      this.chatSocket.emitTyping(conv.id);
    } else {
      this.chatSocket.emitStopTyping(conv.id);
    }
  }

  private scrollToBottom(): void {
    const el = this.messagesViewport?.nativeElement;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }
}
