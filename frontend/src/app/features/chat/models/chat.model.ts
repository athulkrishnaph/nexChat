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
}

export interface Message {
  id: string;
  conversationId: string;
  sender: User | string;
  content: string;
  attachments?: MessageAttachment[];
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
}

export interface SendMessagePayload {
  conversationId: string;
  content: string;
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
