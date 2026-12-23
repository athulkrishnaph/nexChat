import { Component, DestroyRef, OnInit, Signal, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ConfirmationDialog } from '../../../../shared/components/confirmation-dialog/confirmation-dialog';
import { Conversation } from '../../models/chat.model';
import { ChatApiService } from '../../services/chat-api.service';
import { ChatSocketService } from '../../services/chat-socket.service';
import { ChatStateService } from '../../stores/chat-state.service';
import { ChatWindow } from '../chat-window/chat-window';
import { ConversationList } from '../conversation-list/conversation-list';

@Component({
  selector: 'app-chat-layout',
  standalone: true,
  imports: [ConversationList, ChatWindow, ConfirmationDialog],
  templateUrl: './chat-layout.html',
  styleUrl: './chat-layout.scss'
})
export class ChatLayout implements OnInit {
  readonly activeConversationId: Signal<string | null>;
  readonly error: Signal<string | null>;
  readonly mobileShowChat = signal(false);
  readonly pendingDeleteConversation = signal<Conversation | null>(null);
  readonly deletingConversation = signal(false);

  constructor(
    private readonly chatApi: ChatApiService,
    private readonly chatState: ChatStateService,
    private readonly chatSocket: ChatSocketService,
    private readonly destroyRef: DestroyRef
  ) {
    this.activeConversationId = this.chatState.activeConversationId;
    this.error = this.chatState.error;
  }

  get deleteConversationName(): string {
    const conv = this.pendingDeleteConversation();
    return conv ? this.chatState.getConversationTitle(conv) : 'this conversation';
  }

  get deleteConversationMessage(): string {
    const conv = this.pendingDeleteConversation();
    if (conv?.isGroup) {
      return `Leave and delete group "${this.deleteConversationName}" from your view? Other members will remain in the group.`;
    }
    return `Delete your conversation with ${this.deleteConversationName} from your view? The other participant will still be able to see it.`;
  }

  ngOnInit(): void {
    this.chatApi
      .getConversations()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (conversations) => {
          const currentActiveId = this.chatState.activeConversationId();
          if (currentActiveId) {
            this.mobileShowChat.set(true);
            this.loadConversationMessages(currentActiveId);
          } else if (conversations.length > 0 && window.innerWidth >= 768) {
            this.onSelectConversation(conversations[0]);
          }
        }
      });
  }

  onSelectConversation(conversation: Conversation): void {
    const previousId = this.chatState.activeConversationId();
    if (previousId && previousId !== conversation.id) {
      this.chatSocket.leaveConversation(previousId);
    }

    this.chatState.setActiveConversation(conversation.id);
    this.mobileShowChat.set(true);
    this.loadConversationMessages(conversation.id);
  }

  onRequestDeleteConversation(conversation: Conversation): void {
    this.pendingDeleteConversation.set(conversation);
  }

  onCancelDeleteConversation(): void {
    this.pendingDeleteConversation.set(null);
  }

  onConfirmDeleteConversation(): void {
    const conv = this.pendingDeleteConversation();
    if (!conv || this.deletingConversation()) {
      return;
    }

    this.deletingConversation.set(true);
    this.chatApi
      .deleteConversation(conv.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.chatSocket.leaveConversation(conv.id);
          if (this.chatState.activeConversationId() === null) {
            this.mobileShowChat.set(false);
          }
          this.deletingConversation.set(false);
          this.pendingDeleteConversation.set(null);
        },
        error: () => {
          this.deletingConversation.set(false);
          this.pendingDeleteConversation.set(null);
        }
      });
  }

  onBackToList(): void {
    this.mobileShowChat.set(false);
  }

  private loadConversationMessages(conversationId: string): void {
    this.chatSocket.joinConversation(conversationId);
    this.chatApi
      .getMessages(conversationId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.chatSocket.emitMarkRead(conversationId);
          this.chatApi
            .markAsRead(conversationId)
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe();
        }
      });
  }
}
