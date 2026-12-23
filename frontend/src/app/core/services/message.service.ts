import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { Injectable } from '@angular/core';
import {
  Observable,
  catchError,
  finalize,
  from,
  map,
  switchMap,
  tap,
  throwError
} from 'rxjs';
import { environment } from '../../../environments/environment';
import { Conversation, Message } from '../../features/chat/models/chat.model';
import { ChatStateService } from '../../features/chat/stores/chat-state.service';
import { ApiErrorResponse } from '../models/api.model';
import {
  DecryptedMessagePayload,
  EncryptedAttachmentPointer,
  SendEncryptedMessageRequest
} from '../models/e2ee.model';
import { AuthStateService } from './auth-state.service';
import { EncryptionService } from './encryption.service';
import { KeyManagementService } from './key-management.service';
import { SocketService } from './socket.service';
import { ToastService } from './toast.service';

/**
 * Coordinates E2EE message encryption/decryption with HTTP & Socket.IO delivery.
 * Plaintext messages never leave this service unencrypted.
 */
@Injectable({
  providedIn: 'root'
})
export class MessageService {
  private readonly conversationsApi = `${environment.apiUrl}/conversations`;
  private readonly messagesApi = `${environment.apiUrl}/messages`;

  constructor(
    private readonly http: HttpClient,
    private readonly encryption: EncryptionService,
    private readonly keyManagement: KeyManagementService,
    private readonly socketService: SocketService,
    private readonly chatState: ChatStateService,
    private readonly authState: AuthStateService,
    private readonly toast: ToastService
  ) {}

  getMessages(conversationId: string): Observable<Message[]> {
    this.chatState.setLoadingMessages(true);
    this.chatState.setError(null);

    return from(this.encryption.ensureInitialized()).pipe(
      switchMap(() => {
        const deviceId = this.encryption.currentDeviceId;
        let params = new HttpParams();
        if (deviceId) {
          params = params.set('deviceId', String(deviceId));
        }
        return this.http.get<{ messages: Message[] }>(`${this.messagesApi}/${conversationId}`, {
          params
        });
      }),
      map((res) => res.messages),
      switchMap((encryptedMessages) => from(this.encryption.decryptMessageBatch(encryptedMessages))),
      tap((decryptedMessages) => {
        this.chatState.setMessages(conversationId, decryptedMessages);
      }),
      catchError((err: unknown) => {
        const message = this.extractError(err, 'Failed to load encrypted messages.');
        this.chatState.setError(message);
        return throwError(() => new Error(message));
      }),
      finalize(() => this.chatState.setLoadingMessages(false))
    );
  }

  sendMessage(
    conversation: Conversation,
    text: string,
    attachments?: EncryptedAttachmentPointer[],
    forwarded = false
  ): Observable<Message> {
    this.chatState.setSendingMessage(true);

    const payload: DecryptedMessagePayload = {
      text: text.trim(),
      attachments: attachments?.length ? attachments : undefined,
      timestamp: Date.now()
    };

    return from(this.encryption.encryptForConversation(conversation, payload)).pipe(
      switchMap((encrypted) => {
        const req: SendEncryptedMessageRequest = {
          conversationId: conversation.id,
          clientMessageId: encrypted.clientMessageId,
          senderDeviceId: encrypted.senderDeviceId,
          forwarded,
          envelopes: encrypted.envelopes
        };
        return from(this.transmitEncryptedMessage(req)).pipe(
          switchMap((serverMessage) =>
            from(this.encryption.cacheOutgoingMessage(serverMessage, payload))
          )
        );
      }),
      tap((decryptedMessage) => {
        this.chatState.addMessage(decryptedMessage);
      }),
      catchError((err: unknown) => {
        const message = this.extractError(err, 'Failed to send encrypted message.');
        this.toast.error(message);
        return throwError(() => new Error(message));
      }),
      finalize(() => this.chatState.setSendingMessage(false))
    );
  }

  sendMediaMessage(
    conversation: Conversation,
    files: File[],
    caption = ''
  ): Observable<Message> {
    if (files.length === 0) {
      return throwError(() => new Error('Please attach at least one file.'));
    }

    this.chatState.setSendingMessage(true);

    return from(this.uploadEncryptedFiles(conversation.id, files)).pipe(
      switchMap((pointers) => this.sendMessage(conversation, caption, pointers, false)),
      catchError((err: unknown) => {
        const message = this.extractError(err, 'Failed to encrypt and upload attachment.');
        this.toast.error(message);
        return throwError(() => new Error(message));
      }),
      finalize(() => this.chatState.setSendingMessage(false))
    );
  }

  editMessage(
    conversation: Conversation,
    message: Message,
    newText: string
  ): Observable<Message> {
    this.chatState.setMutatingMessage(true);

    const payload: DecryptedMessagePayload = {
      text: newText.trim(),
      attachments: message.attachments as EncryptedAttachmentPointer[] | undefined,
      timestamp: Date.now()
    };

    return from(
      this.encryption.encryptForConversation(conversation, payload, message.clientMessageId)
    ).pipe(
      switchMap((encrypted) =>
        this.http
          .patch<{ message: Message }>(
            `${this.conversationsApi}/${conversation.id}/messages/${message.id}`,
            {
              senderDeviceId: encrypted.senderDeviceId,
              envelopes: encrypted.envelopes
            }
          )
          .pipe(
            map((res) => res.message),
            switchMap((updated) => from(this.encryption.cacheOutgoingMessage(updated, payload)))
          )
      ),
      tap((updatedDecrypted) => {
        this.chatState.updateMessage(updatedDecrypted);
        this.toast.success('Message updated.');
      }),
      catchError((err: unknown) => {
        const errMsg = this.extractError(err, 'Failed to edit message.');
        this.toast.error(errMsg);
        return throwError(() => new Error(errMsg));
      }),
      finalize(() => this.chatState.setMutatingMessage(false))
    );
  }

  forwardMessages(
    messages: Message[],
    targetUserIds: string[],
    createOrGetConversation: (participantId: string) => Observable<Conversation>
  ): Observable<number> {
    this.chatState.setMutatingMessage(true);

    const uniqueTargets = Array.from(
      new Set(targetUserIds.filter((id) => id !== this.authState.currentUserId()))
    );

    const runForward = async (): Promise<number> => {
      let forwardedTotal = 0;

      for (const targetUserId of uniqueTargets) {
        const conv = await new Promise<Conversation>((resolve, reject) => {
          createOrGetConversation(targetUserId).subscribe({
            next: resolve,
            error: reject
          });
        });

        for (const msg of messages) {
          if (msg.deletedForEveryone || msg.decryptionError) {
            continue;
          }

          const payload: DecryptedMessagePayload = {
            text: msg.content ?? '',
            attachments: msg.attachments as EncryptedAttachmentPointer[] | undefined,
            timestamp: Date.now()
          };

          const encrypted = await this.encryption.encryptForConversation(conv, payload);
          const sent = await this.transmitEncryptedMessage({
            conversationId: conv.id,
            clientMessageId: encrypted.clientMessageId,
            senderDeviceId: encrypted.senderDeviceId,
            forwarded: true,
            envelopes: encrypted.envelopes
          });

          const cached = await this.encryption.cacheOutgoingMessage(sent, payload);
          this.chatState.addMessage(cached);
          forwardedTotal += 1;
        }
      }

      return forwardedTotal;
    };

    return from(runForward()).pipe(
      tap((count) => {
        this.toast.success(
          `Forwarded ${count} encrypted message${count === 1 ? '' : 's'}.`
        );
      }),
      catchError((err: unknown) => {
        const errMsg = this.extractError(err, 'Failed to forward messages.');
        this.toast.error(errMsg);
        return throwError(() => new Error(errMsg));
      }),
      finalize(() => this.chatState.setMutatingMessage(false))
    );
  }

  private async uploadEncryptedFiles(
    conversationId: string,
    files: File[]
  ): Promise<EncryptedAttachmentPointer[]> {
    const pointers: EncryptedAttachmentPointer[] = [];

    for (const file of files) {
      const { encryptedBlob, fileKey, iv, type } = await this.encryption.encryptAttachment(file);
      const formData = new FormData();
      formData.append('file', encryptedBlob, 'encrypted-payload');

      const uploaded = await new Promise<{ url: string; publicId?: string; size: number }>(
        (resolve, reject) => {
          this.http
            .post<{ attachment: { url: string; publicId?: string; size: number } }>(
              `${this.conversationsApi}/${conversationId}/encrypted-attachments`,
              formData
            )
            .subscribe({
              next: (res) => resolve(res.attachment),
              error: reject
            });
        }
      );

      pointers.push({
        url: uploaded.url,
        publicId: uploaded.publicId,
        type,
        name: file.name,
        mimeType: file.type || 'application/octet-stream',
        size: file.size,
        fileKey,
        iv
      });
    }

    return pointers;
  }

  private async transmitEncryptedMessage(req: SendEncryptedMessageRequest): Promise<Message> {
    if (this.socketService.isConnected) {
      const ack = await this.socketService.sendEncryptedMessage(req);
      if (ack.ok && ack.message) {
        return ack.message;
      }
      if (ack.code === 'STALE_DEVICE') {
        // Refresh recipient devices once if a stale device was revoked concurrently
        for (const env of req.envelopes) {
          this.keyManagement.getUserDevices(env.recipientId).subscribe();
        }
      }
    }

    return new Promise<Message>((resolve, reject) => {
      this.http
        .post<{ message: Message }>(`${this.messagesApi}/send`, req)
        .subscribe({
          next: (res) => resolve(res.message),
          error: reject
        });
    });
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
