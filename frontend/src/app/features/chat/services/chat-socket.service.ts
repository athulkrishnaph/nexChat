import { Injectable } from '@angular/core';
import { Socket, io } from 'socket.io-client';
import { environment } from '../../../../environments/environment';
import { AuthStateService } from '../../../core/services/auth-state.service';
import { UserStateService } from '../../users/stores/user-state.service';
import {
  ConversationDeletedEventPayload,
  Message,
  MessageDeletedEventPayload,
  ReadReceiptEventPayload,
  SendMessagePayload,
  TypingEventPayload,
  UserActivityStatusEventPayload,
  UserDeletedEventPayload,
  UserStatusEventPayload
} from '../models/chat.model';
import { ChatStateService } from '../stores/chat-state.service';
import { ChatApiService } from './chat-api.service';

/**
 * Manages the Socket.IO real-time connection, event listeners, and emitters.
 */
@Injectable({
  providedIn: 'root'
})
export class ChatSocketService {
  private socket: Socket | null = null;

  constructor(
    private readonly authState: AuthStateService,
    private readonly chatState: ChatStateService,
    private readonly chatApi: ChatApiService,
    private readonly userState: UserStateService
  ) {}

  connect(): void {
    const token = this.authState.token();
    if (!token || this.socket?.connected) {
      return;
    }

    if (this.socket) {
      this.socket.auth = { token };
      this.socket.connect();
      return;
    }

    this.socket = io(environment.socketUrl, {
      auth: { token },
      transports: ['websocket', 'polling'],
      autoConnect: true
    });

    this.registerListeners(this.socket);
  }

  disconnect(): void {
    if (this.socket) {
      this.socket.removeAllListeners();
      this.socket.disconnect();
      this.socket = null;
    }
    this.chatState.setSocketConnected(false);
  }

  joinConversation(conversationId: string): void {
    this.socket?.emit('conversation:join', { conversationId });
  }

  leaveConversation(conversationId: string): void {
    this.socket?.emit('conversation:leave', { conversationId });
  }

  sendMessage(payload: SendMessagePayload): boolean {
    if (!this.socket?.connected) {
      return false;
    }
    this.socket.emit('message:send', payload);
    return true;
  }

  emitTyping(conversationId: string): void {
    this.socket?.emit('typing:start', { conversationId });
  }

  emitStopTyping(conversationId: string): void {
    this.socket?.emit('typing:stop', { conversationId });
  }

  emitMarkRead(conversationId: string): void {
    this.socket?.emit('message:read', { conversationId });
  }

  private registerListeners(socket: Socket): void {
    socket.on('connect', () => {
      this.chatState.setSocketConnected(true);
      const activeId = this.chatState.activeConversationId();
      if (activeId) {
        this.joinConversation(activeId);
      }
    });

    socket.on('disconnect', () => {
      this.chatState.setSocketConnected(false);
    });

    socket.on('connect_error', () => {
      this.chatState.setSocketConnected(false);
    });

    socket.on('users:online', (userIds: string[]) => {
      this.userState.setOnlineUserIds(userIds);
    });

    socket.on('user:status', (payload: UserStatusEventPayload) => {
      this.userState.updateUserStatus(payload.userId, payload.status, payload.lastSeen);
    });

    socket.on('user:activity-status', (payload: UserActivityStatusEventPayload) => {
      this.userState.updateUserActivityPreference(payload.userId, payload.showActivityStatus);
      this.chatState.updateParticipantActivityPreference(
        payload.userId,
        payload.showActivityStatus
      );
    });

    socket.on('user:deleted', (payload: UserDeletedEventPayload) => {
      this.userState.removeUser(payload.userId);
      this.chatState.removeConversationsWithUser(payload.userId);
    });

    socket.on('conversation:deleted', (payload: ConversationDeletedEventPayload) => {
      this.chatState.removeConversation(payload.conversationId);
    });

    socket.on('message:new', (message: Message) => {
      const hasConversation = this.chatState
        .conversations()
        .some((conv) => conv.id === message.conversationId);

      this.chatState.addMessage(message);

      if (!hasConversation) {
        this.chatApi.getConversations().subscribe();
      }

      const senderId = this.chatState.getSenderId(message);
      const isCurrentConversation = this.chatState.activeConversationId() === message.conversationId;
      if (isCurrentConversation && senderId !== this.authState.currentUserId()) {
        this.emitMarkRead(message.conversationId);
      }
    });

    socket.on('message:updated', (message: Message) => {
      this.chatState.updateMessage(message);
    });

    socket.on('message:deleted', (payload: MessageDeletedEventPayload) => {
      if (payload.scope === 'everyone' && payload.message) {
        this.chatState.markMessageDeletedForEveryone(
          payload.conversationId,
          payload.messageId,
          payload.message
        );
      }
    });

    socket.on('typing:start', (payload: TypingEventPayload) => {
      this.chatState.setTypingUser(
        payload.conversationId,
        payload.userId,
        payload.userName || 'Someone',
        true
      );
    });

    socket.on('typing:stop', (payload: TypingEventPayload) => {
      this.chatState.setTypingUser(
        payload.conversationId,
        payload.userId,
        payload.userName || 'Someone',
        false
      );
    });

    socket.on('message:read', (payload: ReadReceiptEventPayload) => {
      this.chatState.markConversationRead(payload.conversationId, payload.readerId);
    });
  }
}
