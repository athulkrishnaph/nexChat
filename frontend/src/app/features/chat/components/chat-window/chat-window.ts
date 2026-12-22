import {
  Component,
  DestroyRef,
  ElementRef,
  EventEmitter,
  Output,
  Signal,
  ViewChild,
  effect,
  signal
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { User } from '../../../../core/models/user.model';
import { AuthStateService } from '../../../../core/services/auth-state.service';
import { Avatar } from '../../../../shared/components/avatar/avatar';
import { ConfirmationDialog } from '../../../../shared/components/confirmation-dialog/confirmation-dialog';
import { EmptyState } from '../../../../shared/components/empty-state/empty-state';
import { Loader } from '../../../../shared/components/loader/loader';
import { MessageBubble } from '../../../../shared/components/message-bubble/message-bubble';
import { StatusIndicator } from '../../../../shared/components/status-indicator/status-indicator';
import { Conversation, DeleteMessageScope, Message } from '../../models/chat.model';
import { ChatApiService } from '../../services/chat-api.service';
import { ChatSocketService } from '../../services/chat-socket.service';
import { ChatStateService } from '../../stores/chat-state.service';
import { MediaMessageSubmit, MessageInput } from '../message-input/message-input';

interface PendingMessageDelete {
  message: Message;
  scope: DeleteMessageScope;
}

@Component({
  selector: 'app-chat-window',
  standalone: true,
  imports: [
    Avatar,
    StatusIndicator,
    MessageBubble,
    MessageInput,
    Loader,
    EmptyState,
    ConfirmationDialog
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

  readonly editingMessageId = signal<string | null>(null);
  readonly pendingDelete = signal<PendingMessageDelete | null>(null);

  constructor(
    private readonly authState: AuthStateService,
    private readonly chatState: ChatStateService,
    private readonly chatApi: ChatApiService,
    private readonly chatSocket: ChatSocketService,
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

    effect(() => {
      this.messages();
      this.typingUsers();
      queueMicrotask(() => this.scrollToBottom());
    });
  }

  get deleteDialogTitle(): string {
    return this.pendingDelete()?.scope === 'everyone' ? 'Delete for Everyone' : 'Delete Message';
  }

  get deleteDialogMessage(): string {
    return this.pendingDelete()?.scope === 'everyone'
      ? 'Delete this message for everyone in the conversation? This action cannot be undone.'
      : 'Delete this message from your view? Other participants will still see it.';
  }

  getConversationTitle(conversation: Conversation): string {
    return this.chatState.getConversationTitle(conversation);
  }

  getOtherParticipant(conversation: Conversation): User | null {
    return this.chatState.getOtherParticipant(conversation);
  }

  isOwnMessage(message: Message): boolean {
    return this.chatState.getSenderId(message) === this.currentUserId();
  }

  onSendMessage(content: string): void {
    const conv = this.activeConversation();
    if (!conv) {
      return;
    }

    const sentViaSocket = this.chatSocket.sendMessage({
      conversationId: conv.id,
      content
    });

    if (!sentViaSocket) {
      this.chatApi
        .sendMessage(conv.id, content)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe();
    }
  }

  onSendMedia(payload: MediaMessageSubmit): void {
    const conv = this.activeConversation();
    if (!conv) {
      return;
    }

    this.chatApi
      .sendMediaMessage(conv.id, payload.files, payload.content)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe();
  }

  onStartEdit(message: Message): void {
    this.editingMessageId.set(message.id);
  }

  onCancelEdit(): void {
    this.editingMessageId.set(null);
  }

  onSaveEdit(message: Message, content: string): void {
    this.chatApi
      .editMessage(message.conversationId, message.id, content)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.editingMessageId.set(null);
        }
      });
  }

  onRequestDelete(message: Message, scope: DeleteMessageScope): void {
    this.pendingDelete.set({ message, scope });
  }

  onCancelDelete(): void {
    this.pendingDelete.set(null);
  }

  onConfirmDelete(): void {
    const pending = this.pendingDelete();
    if (!pending) {
      return;
    }

    this.chatApi
      .deleteMessage(pending.message.conversationId, pending.message.id, pending.scope)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          if (this.editingMessageId() === pending.message.id) {
            this.editingMessageId.set(null);
          }
          this.pendingDelete.set(null);
        },
        error: () => {
          this.pendingDelete.set(null);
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
