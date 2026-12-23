import { Injectable, Signal, computed, signal } from '@angular/core';
import { User, UserStatus } from '../../../core/models/user.model';
import { AuthStateService } from '../../../core/services/auth-state.service';
import { UserStateService } from '../../users/stores/user-state.service';
import { Conversation, Message } from '../models/chat.model';

/**
 * Manages chat conversations, messages, active selection, typing indicators,
 * and unread counts using Angular Signals.
 */
@Injectable({
  providedIn: 'root'
})
export class ChatStateService {
  private readonly conversationsSignal = signal<Conversation[]>([]);
  private readonly activeConversationIdSignal = signal<string | null>(null);
  private readonly messagesByConversationSignal = signal<Record<string, Message[]>>({});
  private readonly typingUsersSignal = signal<Record<string, Array<{ userId: string; userName: string }>>>({});
  private readonly conversationSearchSignal = signal<string>('');
  private readonly socketConnectedSignal = signal<boolean>(false);
  private readonly loadingConversationsSignal = signal<boolean>(false);
  private readonly loadingMessagesSignal = signal<boolean>(false);
  private readonly sendingMessageSignal = signal<boolean>(false);
  private readonly mutatingMessageSignal = signal<boolean>(false);
  private readonly errorSignal = signal<string | null>(null);

  readonly activeConversationId = this.activeConversationIdSignal.asReadonly();
  readonly conversationSearch = this.conversationSearchSignal.asReadonly();
  readonly socketConnected = this.socketConnectedSignal.asReadonly();
  readonly loadingConversations = this.loadingConversationsSignal.asReadonly();
  readonly loadingMessages = this.loadingMessagesSignal.asReadonly();
  readonly sendingMessage = this.sendingMessageSignal.asReadonly();
  readonly mutatingMessage = this.mutatingMessageSignal.asReadonly();
  readonly error = this.errorSignal.asReadonly();

  readonly conversations: Signal<Conversation[]>;
  readonly filteredConversations: Signal<Conversation[]>;
  readonly activeConversation: Signal<Conversation | null>;
  readonly activeMessages: Signal<Message[]>;
  readonly activeTypingUsers: Signal<string[]>;
  readonly totalUnreadCount: Signal<number>;

  constructor(
    private readonly authState: AuthStateService,
    private readonly userState: UserStateService
  ) {
    this.conversations = computed<Conversation[]>(() => {
      const onlineIds = this.userState.onlineUserIds();
      return [...this.conversationsSignal()]
        .map((conv) => ({
          ...conv,
          participants: conv.participants.map((p) => ({
            ...p,
            status: (onlineIds.has(p.id)
              ? 'online'
              : p.status === 'away'
                ? 'away'
                : 'offline') as UserStatus
          }))
        }))
        .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
    });

    this.filteredConversations = computed<Conversation[]>(() => {
      const query = this.conversationSearchSignal().trim().toLowerCase();
      const list = this.conversations();
      if (!query) {
        return list;
      }
      return list.filter((conv) => {
        const title = this.getConversationTitle(conv).toLowerCase();
        const preview = conv.lastMessage?.content?.toLowerCase() ?? '';
        return title.includes(query) || preview.includes(query);
      });
    });

    this.activeConversation = computed<Conversation | null>(() => {
      const activeId = this.activeConversationIdSignal();
      if (!activeId) {
        return null;
      }
      return this.conversations().find((conv) => conv.id === activeId) ?? null;
    });

    this.activeMessages = computed<Message[]>(() => {
      const activeId = this.activeConversationIdSignal();
      if (!activeId) {
        return [];
      }
      return this.messagesByConversationSignal()[activeId] ?? [];
    });

    this.activeTypingUsers = computed<string[]>(() => {
      const activeId = this.activeConversationIdSignal();
      if (!activeId) {
        return [];
      }
      const currentUserId = this.authState.currentUserId();
      const entries = this.typingUsersSignal()[activeId] ?? [];
      return entries.filter((item) => item.userId !== currentUserId).map((item) => item.userName);
    });

    this.totalUnreadCount = computed<number>(() =>
      this.conversationsSignal().reduce((total, conv) => total + (conv.unreadCount || 0), 0)
    );
  }

  setConversations(conversations: Conversation[]): void {
    this.conversationsSignal.set(conversations);
  }

  upsertConversation(conversation: Conversation): void {
    this.conversationsSignal.update((list) => {
      const existing = list.find((c) => c.id === conversation.id);
      if (existing) {
        const mergedLast =
          existing.lastMessage?.decryptedPayload &&
          conversation.lastMessage?.clientMessageId === existing.lastMessage.clientMessageId &&
          !conversation.lastMessage?.decryptedPayload
            ? existing.lastMessage
            : (conversation.lastMessage ?? existing.lastMessage);

        return list.map((c) =>
          c.id === conversation.id ? { ...c, ...conversation, lastMessage: mergedLast } : c
        );
      }
      return [conversation, ...list];
    });
  }

  setActiveConversation(conversationId: string | null): void {
    this.activeConversationIdSignal.set(conversationId);
    if (conversationId) {
      this.clearUnreadCount(conversationId);
    }
  }

  setMessages(conversationId: string, messages: Message[]): void {
    this.messagesByConversationSignal.update((map) => ({
      ...map,
      [conversationId]: messages
    }));
  }

  addMessage(message: Message): void {
    const convId = message.conversationId;
    const currentUserId = this.authState.currentUserId();
    const senderId = this.getSenderId(message);
    const isOwnMessage = senderId === currentUserId;
    const isViewingConversation = this.activeConversationIdSignal() === convId;

    this.messagesByConversationSignal.update((map) => {
      const existing = map[convId] ?? [];
      if (
        existing.some(
          (m) =>
            m.id === message.id ||
            (Boolean(message.clientMessageId) && m.clientMessageId === message.clientMessageId)
        )
      ) {
        return map;
      }
      return {
        ...map,
        [convId]: [...existing, message]
      };
    });

    this.conversationsSignal.update((list) =>
      list.map((conv) => {
        if (conv.id !== convId) {
          return conv;
        }
        const shouldIncrementUnread = !isOwnMessage && !isViewingConversation;
        return {
          ...conv,
          lastMessage: message,
          updatedAt: message.createdAt,
          unreadCount: shouldIncrementUnread ? conv.unreadCount + 1 : conv.unreadCount
        };
      })
    );
  }

  updateMessage(updated: Message): void {
    const convId = updated.conversationId;

    this.messagesByConversationSignal.update((map) => {
      const existing = map[convId];
      if (!existing) {
        return map;
      }
      return {
        ...map,
        [convId]: existing.map((msg) => (msg.id === updated.id ? updated : msg))
      };
    });

    this.conversationsSignal.update((list) =>
      list.map((conv) =>
        conv.id === convId && conv.lastMessage?.id === updated.id
          ? { ...conv, lastMessage: updated }
          : conv
      )
    );
  }

  removeMessageForMe(conversationId: string, messageId: string, nextLastMessage?: Message | null): void {
    let fallbackLastMessage: Message | null = nextLastMessage ?? null;

    this.messagesByConversationSignal.update((map) => {
      const existing = map[conversationId];
      if (!existing) {
        return map;
      }
      const filtered = existing.filter((msg) => msg.id !== messageId);
      if (nextLastMessage === undefined) {
        fallbackLastMessage = filtered.length > 0 ? filtered[filtered.length - 1] : null;
      }
      return {
        ...map,
        [conversationId]: filtered
      };
    });

    this.conversationsSignal.update((list) =>
      list.map((conv) => {
        if (conv.id !== conversationId) {
          return conv;
        }
        if (conv.lastMessage?.id !== messageId) {
          return conv;
        }
        return {
          ...conv,
          lastMessage: fallbackLastMessage
        };
      })
    );
  }

  markMessageDeletedForEveryone(conversationId: string, messageId: string, updatedMessage: Message): void {
    this.updateMessage({
      ...updatedMessage,
      id: messageId,
      conversationId,
      deletedForEveryone: true,
      edited: false,
      forwarded: false,
      attachments: [],
      content: 'This message was deleted'
    });
  }

  removeMessagesForMe(
    conversationId: string,
    messageIds: string[],
    nextLastMessage?: Message | null
  ): void {
    const idSet = new Set(messageIds);
    let fallbackLastMessage: Message | null = nextLastMessage ?? null;

    this.messagesByConversationSignal.update((map) => {
      const existing = map[conversationId];
      if (!existing) {
        return map;
      }
      const filtered = existing.filter((msg) => !idSet.has(msg.id));
      if (nextLastMessage === undefined) {
        fallbackLastMessage = filtered.length > 0 ? filtered[filtered.length - 1] : null;
      }
      return {
        ...map,
        [conversationId]: filtered
      };
    });

    this.conversationsSignal.update((list) =>
      list.map((conv) => {
        if (conv.id !== conversationId || !conv.lastMessage || !idSet.has(conv.lastMessage.id)) {
          return conv;
        }
        return {
          ...conv,
          lastMessage: fallbackLastMessage
        };
      })
    );
  }

  markMessagesDeletedForEveryone(
    conversationId: string,
    updatedMessages: Message[]
  ): void {
    for (const msg of updatedMessages) {
      this.markMessageDeletedForEveryone(conversationId, msg.id, msg);
    }
  }

  removeConversation(conversationId: string): void {
    this.conversationsSignal.update((list) => list.filter((conv) => conv.id !== conversationId));

    this.messagesByConversationSignal.update((map) => {
      if (!(conversationId in map)) {
        return map;
      }
      const next = { ...map };
      delete next[conversationId];
      return next;
    });

    if (this.activeConversationIdSignal() === conversationId) {
      this.activeConversationIdSignal.set(null);
    }
  }

  removeConversationsWithUser(userId: string): void {
    const removedIds = new Set<string>();

    this.conversationsSignal.update((list) =>
      list
        .filter((conv) => {
          const involvesUser = conv.participants.some((p) => p.id === userId);
          if (!conv.isGroup && involvesUser) {
            removedIds.add(conv.id);
            return false;
          }
          return true;
        })
        .map((conv) =>
          conv.isGroup
            ? {
                ...conv,
                participants: conv.participants.filter((p) => p.id !== userId)
              }
            : conv
        )
    );

    if (removedIds.size > 0) {
      this.messagesByConversationSignal.update((map) => {
        const next = { ...map };
        for (const id of removedIds) {
          delete next[id];
        }
        return next;
      });

      const activeId = this.activeConversationIdSignal();
      if (activeId && removedIds.has(activeId)) {
        this.activeConversationIdSignal.set(null);
      }
    }
  }

  updateParticipantActivityPreference(userId: string, showActivityStatus: boolean): void {
    this.conversationsSignal.update((list) =>
      list.map((conv) => ({
        ...conv,
        participants: conv.participants.map((p) =>
          p.id === userId ? { ...p, showActivityStatus } : p
        )
      }))
    );
  }

  markConversationRead(conversationId: string, readerId?: string): void {
    const currentUserId = this.authState.currentUserId();
    if (!readerId || readerId === currentUserId) {
      this.clearUnreadCount(conversationId);
    }

    const effectiveReaderId = readerId || currentUserId;
    if (!effectiveReaderId) {
      return;
    }

    this.messagesByConversationSignal.update((map) => {
      const messages = map[conversationId];
      if (!messages) {
        return map;
      }
      return {
        ...map,
        [conversationId]: messages.map((msg) => {
          const senderId = this.getSenderId(msg);
          return senderId !== effectiveReaderId ? { ...msg, read: true } : msg;
        })
      };
    });
  }

  clearUnreadCount(conversationId: string): void {
    this.conversationsSignal.update((list) =>
      list.map((conv) => (conv.id === conversationId ? { ...conv, unreadCount: 0 } : conv))
    );
  }

  setTypingUser(conversationId: string, userId: string, userName: string, isTyping: boolean): void {
    this.typingUsersSignal.update((map) => {
      const current = map[conversationId] ?? [];
      const filtered = current.filter((u) => u.userId !== userId);
      const next = isTyping ? [...filtered, { userId, userName }] : filtered;
      return {
        ...map,
        [conversationId]: next
      };
    });
  }

  setConversationSearch(query: string): void {
    this.conversationSearchSignal.set(query);
  }

  setSocketConnected(connected: boolean): void {
    this.socketConnectedSignal.set(connected);
  }

  setLoadingConversations(loading: boolean): void {
    this.loadingConversationsSignal.set(loading);
  }

  setLoadingMessages(loading: boolean): void {
    this.loadingMessagesSignal.set(loading);
  }

  setSendingMessage(sending: boolean): void {
    this.sendingMessageSignal.set(sending);
  }

  setMutatingMessage(mutating: boolean): void {
    this.mutatingMessageSignal.set(mutating);
  }

  setError(error: string | null): void {
    this.errorSignal.set(error);
  }

  getOtherParticipant(conversation: Conversation): User | null {
    const currentUserId = this.authState.currentUserId();
    return conversation.participants.find((p) => p.id !== currentUserId) ?? conversation.participants[0] ?? null;
  }

  getConversationTitle(conversation: Conversation): string {
    if (conversation.isGroup && conversation.name) {
      return conversation.name;
    }
    return this.getOtherParticipant(conversation)?.name ?? 'Conversation';
  }

  getSenderId(message: Message): string {
    if (message.senderId) {
      return message.senderId;
    }
    return typeof message.sender === 'string' ? message.sender : message.sender?.id ?? '';
  }

  reset(): void {
    this.conversationsSignal.set([]);
    this.activeConversationIdSignal.set(null);
    this.messagesByConversationSignal.set({});
    this.typingUsersSignal.set({});
    this.conversationSearchSignal.set('');
    this.socketConnectedSignal.set(false);
    this.loadingConversationsSignal.set(false);
    this.loadingMessagesSignal.set(false);
    this.sendingMessageSignal.set(false);
    this.mutatingMessageSignal.set(false);
    this.errorSignal.set(null);
  }
}
