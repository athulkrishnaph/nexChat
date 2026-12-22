import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable, catchError, finalize, map, of, tap, throwError } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { ApiErrorResponse } from '../../../core/models/api.model';
import { AuthStateService } from '../../../core/services/auth-state.service';
import { ToastService } from '../../../core/services/toast.service';
import {
  BulkDeleteMessagesResponse,
  Conversation,
  DeleteMessageScope,
  ForwardMessagesResponse,
  Message,
  MessageDeletedEventPayload
} from '../models/chat.model';
import { ChatStateService } from '../stores/chat-state.service';

/**
 * Handles HTTP communication for conversations and messages and syncs ChatStateService.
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
    private readonly toast: ToastService
  ) {}

  getConversations(): Observable<Conversation[]> {
    this.chatState.setLoadingConversations(true);
    this.chatState.setError(null);

    return this.http.get<{ conversations: Conversation[] }>(this.apiBase).pipe(
      map((res) => res.conversations),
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

    return this.http
      .post<{ conversation: Conversation }>(this.apiBase, { participantId })
      .pipe(
        map((res) => res.conversation),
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

  getMessages(conversationId: string): Observable<Message[]> {
    this.chatState.setLoadingMessages(true);
    this.chatState.setError(null);

    return this.http
      .get<{ messages: Message[] }>(`${this.apiBase}/${conversationId}/messages`)
      .pipe(
        map((res) => res.messages),
        tap((messages) => {
          this.chatState.setMessages(conversationId, messages);
        }),
        catchError((err: unknown) => {
          const message = this.extractError(err, 'Failed to load messages.');
          this.chatState.setError(message);
          return throwError(() => new Error(message));
        }),
        finalize(() => this.chatState.setLoadingMessages(false))
      );
  }

  sendMessage(conversationId: string, content: string): Observable<Message> {
    this.chatState.setSendingMessage(true);

    return this.http
      .post<{ message: Message }>(`${this.apiBase}/${conversationId}/messages`, {
        content
      })
      .pipe(
        map((res) => res.message),
        tap((message) => {
          this.chatState.addMessage(message);
        }),
        catchError((err: unknown) => {
          const message = this.extractError(err, 'Failed to send message.');
          this.toast.error(message);
          return throwError(() => new Error(message));
        }),
        finalize(() => this.chatState.setSendingMessage(false))
      );
  }

  sendMediaMessage(conversationId: string, files: File[], content = ''): Observable<Message> {
    this.chatState.setSendingMessage(true);

    const formData = new FormData();
    for (const file of files) {
      formData.append('files', file);
    }
    if (content.trim()) {
      formData.append('content', content.trim());
    }

    return this.http
      .post<{ message: Message }>(`${this.apiBase}/${conversationId}/attachments`, formData)
      .pipe(
        map((res) => res.message),
        tap((message) => {
          this.chatState.addMessage(message);
        }),
        catchError((err: unknown) => {
          const message = this.extractError(err, 'Failed to upload attachments.');
          this.toast.error(message);
          return throwError(() => new Error(message));
        }),
        finalize(() => this.chatState.setSendingMessage(false))
      );
  }

  editMessage(conversationId: string, messageId: string, content: string): Observable<Message> {
    this.chatState.setMutatingMessage(true);

    return this.http
      .patch<{ message: Message }>(`${this.apiBase}/${conversationId}/messages/${messageId}`, {
        content
      })
      .pipe(
        map((res) => res.message),
        tap((updated) => {
          this.chatState.updateMessage(updated);
          this.toast.success('Message updated.');
        }),
        catchError((err: unknown) => {
          const message = this.extractError(err, 'Failed to edit message.');
          this.toast.error(message);
          return throwError(() => new Error(message));
        }),
        finalize(() => this.chatState.setMutatingMessage(false))
      );
  }

  deleteMessage(
    conversationId: string,
    messageId: string,
    scope: DeleteMessageScope
  ): Observable<MessageDeletedEventPayload> {
    this.chatState.setMutatingMessage(true);
    const params = new HttpParams().set('scope', scope);

    return this.http
      .delete<MessageDeletedEventPayload>(
        `${this.apiBase}/${conversationId}/messages/${messageId}`,
        { params }
      )
      .pipe(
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

  forwardMessages(
    messageIds: string[],
    targetUserIds: string[]
  ): Observable<ForwardMessagesResponse> {
    this.chatState.setMutatingMessage(true);

    return this.http
      .post<ForwardMessagesResponse>(`${this.apiBase}/forward`, {
        messageIds,
        targetUserIds
      })
      .pipe(
        tap((res) => {
          for (const conv of res.conversations) {
            this.chatState.upsertConversation(conv);
          }
          this.toast.success(
            `Forwarded ${res.forwardedCount} message${res.forwardedCount > 1 ? 's' : ''}.`
          );
        }),
        catchError((err: unknown) => {
          const message = this.extractError(err, 'Failed to forward messages.');
          this.toast.error(message);
          return throwError(() => new Error(message));
        }),
        finalize(() => this.chatState.setMutatingMessage(false))
      );
  }

  deleteConversation(conversationId: string): Observable<void> {
    this.chatState.setError(null);

    return this.http
      .delete<{ message: string; conversationId: string }>(`${this.apiBase}/${conversationId}`)
      .pipe(
        tap(() => {
          this.chatState.removeConversation(conversationId);
          this.toast.info('Conversation deleted.');
        }),
        map(() => void 0),
        catchError((err: unknown) => {
          const message = this.extractError(err, 'Failed to delete conversation.');
          this.toast.error(message);
          return throwError(() => new Error(message));
        })
      );
  }

  markAsRead(conversationId: string): Observable<void> {
    this.chatState.markConversationRead(conversationId, this.authState.currentUserId());

    return this.http.patch<void>(`${this.apiBase}/${conversationId}/read`, {}).pipe(
      catchError(() => of(void 0))
    );
  }

  private extractError(err: unknown, fallback: string): string {
    if (err instanceof HttpErrorResponse) {
      const body = err.error as ApiErrorResponse | null;
      if (body?.message) {
        return body.message;
      }
      if (err.status === 0) {
        return 'Cannot reach the chat server.';
      }
    }
    return fallback;
  }
}
