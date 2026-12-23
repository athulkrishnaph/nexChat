import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { Injectable } from '@angular/core';
import {
  Observable,
  catchError,
  finalize,
  from,
  map,
  of,
  switchMap,
  tap,
  throwError
} from 'rxjs';
import { environment } from '../../../../environments/environment';
import { ApiErrorResponse } from '../../../core/models/api.model';
import { EncryptedAttachmentPointer } from '../../../core/models/e2ee.model';
import { AuthStateService } from '../../../core/services/auth-state.service';
import { EncryptionService } from '../../../core/services/encryption.service';
import { MessageService } from '../../../core/services/message.service';
import { SocketService } from '../../../core/services/socket.service';
import { ToastService } from '../../../core/services/toast.service';
import {
  BulkDeleteMessagesResponse,
  Conversation,
  DeleteMessageScope,
  Message,
  MessageDeletedEventPayload,
  UpdateGroupPayload
} from '../models/chat.model';
import { ChatStateService } from '../stores/chat-state.service';

/**
 * Handles conversation & message operations for the Chat feature, delegating
 * E2EE message encryption/decryption to MessageService & EncryptionService.
 */
@Injectable({
  providedIn: 'root'
})
export class ChatApiService {
  private readonly apiBase = `${environment.apiUrl}/conversations`;

  constructor(
    private readonly http: HttpClient,
    private readonly chatState: ChatStateService,
    private readonly authState: AuthStateService,
    private readonly encryption: EncryptionService,
    private readonly messageService: MessageService,
    private readonly socketService: SocketService,
    private readonly toast: ToastService
  ) {
    this.socketService.onMissingConversationRefresh(() => {
      this.getConversations().subscribe();
    });
  }

  getConversations(): Observable<Conversation[]> {
    this.chatState.setLoadingConversations(true);
    this.chatState.setError(null);

    return from(this.encryption.ensureInitialized()).pipe(
      switchMap(() => {
        const deviceId = this.encryption.currentDeviceId;
        let params = new HttpParams();
        if (deviceId) {
          params = params.set('deviceId', String(deviceId));
        }
        return this.http.get<{ conversations: Conversation[] }>(this.apiBase, { params });
      }),
      map((res) => res.conversations),
      switchMap((conversations) => from(this.decryptConversationPreviews(conversations))),
      tap((conversations) => {
        this.chatState.setConversations(conversations);
      }),
      catchError((err: unknown) => {
        const message = this.extractError(err, 'Failed to load conversations.');
        this.chatState.setError(message);
        return throwError(() => new Error(message));
      }),
      finalize(() => this.chatState.setLoadingConversations(false))
    );
  }

  createOrGetConversation(participantId: string): Observable<Conversation> {
    this.chatState.setError(null);

    const deviceId = this.encryption.currentDeviceId;
    let params = new HttpParams();
    if (deviceId) {
      params = params.set('deviceId', String(deviceId));
    }

    return this.http
      .post<{ conversation: Conversation }>(this.apiBase, { participantId }, { params })
      .pipe(
        map((res) => res.conversation),
        switchMap((conversation) => from(this.decryptSingleConversationPreview(conversation))),
        tap((conversation) => {
          this.chatState.upsertConversation(conversation);
        }),
        catchError((err: unknown) => {
          const message = this.extractError(err, 'Failed to open conversation.');
          this.toast.error(message);
          return throwError(() => new Error(message));
        })
      );
  }

  createGroupConversation(
    name: string,
    participantIds: string[],
    description = '',
    icon = ''
  ): Observable<Conversation> {
    this.chatState.setError(null);

    const deviceId = this.encryption.currentDeviceId;
    let params = new HttpParams();
    if (deviceId) {
      params = params.set('deviceId', String(deviceId));
    }

    return this.http
      .post<{ conversation: Conversation }>(
        this.apiBase,
        {
          isGroup: true,
          name: name.trim(),
          description: description.trim(),
          icon: icon.trim() || undefined,
          participantIds
        },
        { params }
      )
      .pipe(
        map((res) => res.conversation),
        tap((conversation) => {
          this.chatState.upsertConversation(conversation);
          this.toast.success(`Group "${conversation.name}" created.`);
        }),
        catchError((err: unknown) => {
          const message = this.extractError(err, 'Failed to create group chat.');
          this.toast.error(message);
          return throwError(() => new Error(message));
        })
      );
  }

  updateGroupInfo(conversationId: string, payload: UpdateGroupPayload): Observable<Conversation> {
    return this.http
      .patch<{ conversation: Conversation }>(`${this.apiBase}/${conversationId}/group`, payload)
      .pipe(
        map((res) => res.conversation),
        switchMap((conversation) => from(this.decryptSingleConversationPreview(conversation))),
        tap((conversation) => {
          this.chatState.upsertConversation(conversation);
          this.toast.success('Group details updated.');
        }),
        catchError((err: unknown) => {
          const message = this.extractError(err, 'Failed to update group details.');
          this.toast.error(message);
          return throwError(() => new Error(message));
        })
      );
  }

  uploadGroupIcon(conversationId: string, file: File): Observable<Conversation> {
    const formData = new FormData();
    formData.append('icon', file);

    return this.http
      .post<{ conversation: Conversation }>(
        `${this.apiBase}/${conversationId}/group/icon`,
        formData
      )
      .pipe(
        map((res) => res.conversation),
        switchMap((conversation) => from(this.decryptSingleConversationPreview(conversation))),
        tap((conversation) => {
          this.chatState.upsertConversation(conversation);
          this.toast.success('Group icon updated.');
        }),
        catchError((err: unknown) => {
          const message = this.extractError(err, 'Failed to upload group icon.');
          this.toast.error(message);
          return throwError(() => new Error(message));
        })
      );
  }

  addGroupMembers(conversationId: string, memberIds: string[]): Observable<Conversation> {
    return this.http
      .post<{ conversation: Conversation }>(`${this.apiBase}/${conversationId}/group/members`, {
        memberIds
      })
      .pipe(
        map((res) => res.conversation),
        switchMap((conversation) => from(this.decryptSingleConversationPreview(conversation))),
        tap((conversation) => {
          this.chatState.upsertConversation(conversation);
          this.toast.success('Members added to group.');
        }),
        catchError((err: unknown) => {
          const message = this.extractError(err, 'Failed to add members.');
          this.toast.error(message);
          return throwError(() => new Error(message));
        })
      );
  }

  removeGroupMember(conversationId: string, memberId: string): Observable<Conversation> {
    return this.http
      .delete<{ conversation: Conversation }>(
        `${this.apiBase}/${conversationId}/group/members/${memberId}`
      )
      .pipe(
        map((res) => res.conversation),
        switchMap((conversation) => from(this.decryptSingleConversationPreview(conversation))),
        tap((conversation) => {
          this.chatState.upsertConversation(conversation);
          this.toast.info('Member removed from group.');
        }),
        catchError((err: unknown) => {
          const message = this.extractError(err, 'Failed to remove member.');
          this.toast.error(message);
          return throwError(() => new Error(message));
        })
      );
  }

  updateGroupAdmin(
    conversationId: string,
    memberId: string,
    isAdmin: boolean
  ): Observable<Conversation> {
    return this.http
      .patch<{ conversation: Conversation }>(
        `${this.apiBase}/${conversationId}/group/admins/${memberId}`,
        { isAdmin }
      )
      .pipe(
        map((res) => res.conversation),
        switchMap((conversation) => from(this.decryptSingleConversationPreview(conversation))),
        tap((conversation) => {
          this.chatState.upsertConversation(conversation);
          this.toast.success(isAdmin ? 'Member promoted to Admin.' : 'Admin role removed.');
        }),
        catchError((err: unknown) => {
          const message = this.extractError(err, 'Failed to update admin role.');
          this.toast.error(message);
          return throwError(() => new Error(message));
        })
      );
  }

  getMessages(conversationId: string): Observable<Message[]> {
    return this.messageService.getMessages(conversationId);
  }

  sendMessage(conversation: Conversation, content: string): Observable<Message> {
    return this.messageService.sendMessage(conversation, content);
  }

  sendMediaMessage(
    conversation: Conversation,
    files: File[],
    content = ''
  ): Observable<Message> {
    return this.messageService.sendMediaMessage(conversation, files, content);
  }

  editMessage(
    conversation: Conversation,
    message: Message,
    content: string
  ): Observable<Message> {
    return this.messageService.editMessage(conversation, message, content);
  }

  deleteMessage(
    conversationId: string,
    messageId: string,
    scope: DeleteMessageScope
  ): Observable<MessageDeletedEventPayload> {
    this.chatState.setMutatingMessage(true);
    let params = new HttpParams().set('scope', scope);
    if (this.encryption.currentDeviceId) {
      params = params.set('deviceId', String(this.encryption.currentDeviceId));
    }

    return this.http
      .delete<MessageDeletedEventPayload>(
        `${this.apiBase}/${conversationId}/messages/${messageId}`,
        { params }
      )
      .pipe(
        switchMap((res) => {
          const invalidate = this.encryption.invalidateMessageCache(res.clientMessageId, messageId);
          if (res.lastMessage) {
            return from(
              invalidate.then(async () => ({
                ...res,
                lastMessage: await this.encryption.decryptMessageRecord(res.lastMessage!)
              }))
            );
          }
          return from(invalidate.then(() => res));
        }),
        tap((res) => {
          if (res.scope === 'everyone' && res.message) {
            this.chatState.markMessageDeletedForEveryone(conversationId, messageId, res.message);
            this.toast.info('Message deleted for everyone.');
          } else {
            this.chatState.removeMessageForMe(conversationId, messageId, res.lastMessage);
            this.toast.info('Message deleted for you.');
          }
        }),
        catchError((err: unknown) => {
          const message = this.extractError(err, 'Failed to delete message.');
          this.toast.error(message);
          return throwError(() => new Error(message));
        }),
        finalize(() => this.chatState.setMutatingMessage(false))
      );
  }

  bulkDeleteMessages(
    conversationId: string,
    messageIds: string[],
    scope: DeleteMessageScope
  ): Observable<BulkDeleteMessagesResponse> {
    this.chatState.setMutatingMessage(true);

    return this.http
      .post<BulkDeleteMessagesResponse>(
        `${this.apiBase}/${conversationId}/messages/bulk-delete`,
        { messageIds, scope }
      )
      .pipe(
        switchMap((res) =>
          from(
            Promise.all(
              messageIds.map((id) => this.encryption.invalidateMessageCache(undefined, id))
            ).then(async () => ({
              ...res,
              lastMessage: res.lastMessage
                ? await this.encryption.decryptMessageRecord(res.lastMessage)
                : res.lastMessage
            }))
          )
        ),
        tap((res) => {
          if (res.scope === 'everyone' && res.messages) {
            this.chatState.markMessagesDeletedForEveryone(conversationId, res.messages);
            this.toast.info('Selected messages deleted for everyone.');
          } else {
            this.chatState.removeMessagesForMe(conversationId, res.messageIds, res.lastMessage);
            this.toast.info('Selected messages deleted for you.');
          }
        }),
        catchError((err: unknown) => {
          const message = this.extractError(err, 'Failed to delete selected messages.');
          this.toast.error(message);
          return throwError(() => new Error(message));
        }),
        finalize(() => this.chatState.setMutatingMessage(false))
      );
  }

  forwardMessages(messages: Message[], targetUserIds: string[]): Observable<number> {
    return this.messageService.forwardMessages(messages, targetUserIds, (id) =>
      this.createOrGetConversation(id)
    );
  }

  markAsRead(conversationId: string): Observable<void> {
    const currentUserId = this.authState.currentUserId();
    this.chatState.markConversationRead(conversationId, currentUserId);

    return this.http.patch<void>(`${this.apiBase}/${conversationId}/read`, {}).pipe(
      catchError(() => of(void 0))
    );
  }

  deleteConversation(conversationId: string): Observable<void> {
    return this.http
      .delete<{ message: string; conversationId: string }>(`${this.apiBase}/${conversationId}`)
      .pipe(
        map(() => void 0),
        tap(() => {
          this.chatState.removeConversation(conversationId);
          this.toast.info('Conversation deleted from your list.');
        }),
        catchError((err: unknown) => {
          const message = this.extractError(err, 'Failed to delete conversation.');
          this.toast.error(message);
          return throwError(() => new Error(message));
        })
      );
  }

  decryptAttachmentUrl(pointer: EncryptedAttachmentPointer): Promise<string> {
    return this.encryption.decryptAttachmentUrl(pointer);
  }

  private async decryptConversationPreviews(
    conversations: Conversation[]
  ): Promise<Conversation[]> {
    return Promise.all(
      conversations.map((conv) => this.decryptSingleConversationPreview(conv))
    );
  }

  private async decryptSingleConversationPreview(conv: Conversation): Promise<Conversation> {
    if (!conv.lastMessage) {
      return conv;
    }
    const decryptedLast = await this.encryption.decryptMessageRecord(conv.lastMessage);
    return {
      ...conv,
      lastMessage: decryptedLast
    };
  }

  private extractError(err: unknown, fallback: string): string {
    if (err instanceof HttpErrorResponse) {
      const body = err.error as ApiErrorResponse | null;
      if (body?.message) {
        return body.message;
      }
      if (body?.errors?.length) {
        return body.errors.map((e) => e.message).join(', ');
      }
    }
    if (err instanceof Error && err.message) {
      return err.message;
    }
    return fallback;
  }
}
