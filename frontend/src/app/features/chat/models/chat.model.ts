import {
  DecryptedMessagePayload,
  EncryptedAttachmentPointer,
  EncryptedProtocolHeader,
  RegisteredDevice,
  WireMessageType
} from '../../../core/models/e2ee.model';
import { User } from '../../../core/models/user.model';

export type DeleteMessageScope = 'me' | 'everyone';
export type AttachmentType = 'image' | 'video' | 'document';

export interface MessageAttachment {
  url: string;
  publicId?: string;
  type: AttachmentType;
  name: string;
  mimeType: string;
  size: number;
  fileKey?: string;
  iv?: string;
}

export interface Message {
  id: string;
  conversationId: string;
  clientMessageId?: string;
  sender: User | string;
  senderId?: string;
  recipientId?: string;
  senderDeviceId?: number;
  recipientDeviceId?: number;
  ciphertext?: string;
  protocolHeader?: EncryptedProtocolHeader;
  messageType?: WireMessageType;
  /** Decrypted message text populated strictly client-side (never sent to or read by server). */
  content: string;
  attachments?: (MessageAttachment | EncryptedAttachmentPointer)[];
  decryptedPayload?: DecryptedMessagePayload;
  decryptionError?: boolean;
  decryptionErrorReason?: string;
  read: boolean;
  readBy?: string[];
  edited?: boolean;
  editedAt?: string;
  forwarded?: boolean;
  deletedForEveryone?: boolean;
  deletedAt?: string;
  createdAt: string;
  updatedAt?: string;
  pending?: boolean;
}

export interface Conversation {
  id: string;
  participants: User[];
  isGroup: boolean;
  name?: string;
  description?: string;
  icon?: string;
  createdBy?: string;
  admins?: string[];
  lastMessage?: Message | null;
  unreadCount: number;
  updatedAt: string;
  createdAt?: string;
}

export interface CreateConversationPayload {
  participantId?: string;
  participantIds?: string[];
  isGroup?: boolean;
  name?: string;
  description?: string;
  icon?: string;
}

export interface UpdateGroupPayload {
  name?: string;
  description?: string;
  icon?: string;
}

export interface TypingEventPayload {
  conversationId: string;
  userId: string;
  userName?: string;
}

export interface UserStatusEventPayload {
  userId: string;
  status: 'online' | 'offline' | 'away';
  lastSeen?: string;
}

export interface ReadReceiptEventPayload {
  conversationId: string;
  readerId: string;
}

export interface MessageDeletedEventPayload {
  conversationId: string;
  messageId: string;
  clientMessageId?: string;
  scope: DeleteMessageScope;
  message?: Message;
  lastMessage?: Message | null;
}

export interface UserDeletedEventPayload {
  userId: string;
}

export interface ConversationDeletedEventPayload {
  conversationId: string;
}

export interface UserActivityStatusEventPayload {
  userId: string;
  showActivityStatus: boolean;
}

export interface DeviceRevokedEventPayload {
  userId: string;
  deviceId: number;
}

export interface UserDevicesUpdatedEventPayload {
  userId: string;
  devices?: RegisteredDevice[];
}

export interface BulkDeleteMessagesResponse {
  scope: DeleteMessageScope;
  conversationId: string;
  messageIds: string[];
  messages?: Message[];
  lastMessage?: Message | null;
}

export interface ForwardMessagesResponse {
  conversations: Conversation[];
  forwardedCount: number;
}
