import { Injectable } from '@angular/core';
import { Socket, io } from 'socket.io-client';
import { environment } from '../../../environments/environment';
import {
  Conversation,
  ConversationDeletedEventPayload,
  DeviceRevokedEventPayload,
  Message,
  MessageDeletedEventPayload,
  ReadReceiptEventPayload,
  TypingEventPayload,
  UserActivityStatusEventPayload,
  UserDeletedEventPayload,
  UserDevicesUpdatedEventPayload,
  UserStatusEventPayload
} from '../../features/chat/models/chat.model';
import { ChatStateService } from '../../features/chat/stores/chat-state.service';
import { UserStateService } from '../../features/users/stores/user-state.service';
import { SendEncryptedMessageRequest } from '../models/e2ee.model';
import { AuthStateService } from './auth-state.service';
import { EncryptionService } from './encryption.service';
import { KeyManagementService } from './key-management.service';
import { ToastService } from './toast.service';

export interface SocketSendAck {
  ok: boolean;
  message?: Message;
  error?: string;
  code?: string;
}

/**
 * Manages the authenticated Socket.IO transport for encrypted message delivery,
 * real-time key/device events, read receipts, and presence indicators.
 */
@Injectable({
  providedIn: 'root'
})
export class SocketService {
  private socket: Socket | null = null;
  private missingConversationRefreshHandler: (() => void) | null = null;

  constructor(
    private readonly authState: AuthStateService,
    private readonly chatState: ChatStateService,
    private readonly userState: UserStateService,
    private readonly encryption: EncryptionService,
    private readonly keyManagement: KeyManagementService,
    private readonly toast: ToastService
  ) {}

  get isConnected(): boolean {
    return Boolean(this.socket?.connected);
  }

  onMissingConversationRefresh(handler: () => void): void {
    this.missingConversationRefreshHandler = handler;
  }

  async connect(): Promise<void> {
    const token = this.authState.token();
    if (!token) {
      return;
    }

    try {
      await this.encryption.ensureInitialized();
    } catch {
      // Allow socket presence connection even if key setup hits a recoverable error
    }

    const deviceId = this.encryption.currentDeviceId;

    if (this.socket?.connected) {
      if (deviceId) {
        this.socket.emit('device:register-socket', { deviceId });
      }
      return;
    }

    if (this.socket) {
      this.socket.auth = deviceId ? { token, deviceId } : { token };
      this.socket.connect();
      return;
    }

    this.socket = io(environment.socketUrl, {
      auth: deviceId ? { token, deviceId } : { token },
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

  sendEncryptedMessage(payload: SendEncryptedMessageRequest): Promise<SocketSendAck> {
    if (!this.socket?.connected) {
      return Promise.resolve({ ok: false, error: 'Socket not connected.' });
    }

    return new Promise<SocketSendAck>((resolve) => {
      this.socket!.timeout(8000).emit(
        'message:send',
        payload,
        (err: Error | null, ack?: SocketSendAck) => {
          if (err) {
            resolve({ ok: false, error: 'Socket acknowledgement timed out.' });
            return;
          }
          resolve(ack ?? { ok: false, error: 'Empty acknowledgement.' });
        }
      );
    });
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
      const deviceId = this.encryption.currentDeviceId;
      if (deviceId) {
        socket.emit('device:register-socket', { deviceId });
      }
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

    socket.on('conversation:created', (conversation: Conversation) => {
      this.chatState.upsertConversation(conversation);
    });

    socket.on('conversation:updated', async (conversation: Conversation) => {
      if (conversation.lastMessage) {
        const decryptedLast = await this.encryption.decryptMessageRecord(conversation.lastMessage);
        this.chatState.upsertConversation({ ...conversation, lastMessage: decryptedLast });
      } else {
        this.chatState.upsertConversation(conversation);
      }
    });

    socket.on('conversation:deleted', (payload: ConversationDeletedEventPayload) => {
      this.chatState.removeConversation(payload.conversationId);
    });

    socket.on('keys:device-revoked', async (payload: DeviceRevokedEventPayload) => {
      const myUserId = this.authState.currentUserId();
      const myDeviceId = this.encryption.currentDeviceId;
      if (payload.userId === myUserId && payload.deviceId === myDeviceId) {
        await this.encryption.handleCurrentDeviceRevoked();
        this.disconnect();
        this.toast.error('This device has been revoked from another session.');
      } else if (payload.userId === myUserId) {
        this.keyManagement.getOwnDevices().subscribe();
      }
    });

    socket.on('user:devices-updated', (payload: UserDevicesUpdatedEventPayload) => {
      if (payload.devices) {
        this.keyManagement.updateCachedUserDevices(payload.userId, payload.devices);
      } else {
        this.keyManagement.getUserDevices(payload.userId).subscribe();
      }
    });

    socket.on('message:new', async (encryptedMessage: Message) => {
      const decrypted = await this.encryption.decryptMessageRecord(encryptedMessage);

      const hasConversation = this.chatState
        .conversations()
        .some((conv) => conv.id === decrypted.conversationId);

      this.chatState.addMessage(decrypted);

      if (!hasConversation) {
        this.missingConversationRefreshHandler?.();
      }

      const senderId = this.chatState.getSenderId(decrypted);
      const isCurrentConversation =
        this.chatState.activeConversationId() === decrypted.conversationId;
      if (isCurrentConversation && senderId !== this.authState.currentUserId()) {
        this.emitMarkRead(decrypted.conversationId);
      }
    });

    socket.on('message:updated', async (encryptedMessage: Message) => {
      // Remove stale cache entry before decrypting edited ciphertext
      await this.encryption.invalidateMessageCache(
        encryptedMessage.clientMessageId,
        encryptedMessage.id
      );
      const decrypted = await this.encryption.decryptMessageRecord(encryptedMessage);
      this.chatState.updateMessage(decrypted);
    });

    socket.on('message:deleted', async (payload: MessageDeletedEventPayload) => {
      if (payload.scope === 'everyone' && payload.message) {
        await this.encryption.invalidateMessageCache(
          payload.clientMessageId ?? payload.message.clientMessageId,
          payload.messageId
        );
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
