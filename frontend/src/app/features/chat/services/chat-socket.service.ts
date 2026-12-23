import { Injectable } from '@angular/core';
import { SocketService } from '../../../core/services/socket.service';

/**
 * Feature facade delegating Socket.IO transport to the core SocketService.
 */
@Injectable({
  providedIn: 'root'
})
export class ChatSocketService {
  constructor(private readonly socketService: SocketService) {}

  connect(): void {
    void this.socketService.connect();
  }

  disconnect(): void {
    this.socketService.disconnect();
  }

  joinConversation(conversationId: string): void {
    this.socketService.joinConversation(conversationId);
  }

  leaveConversation(conversationId: string): void {
    this.socketService.leaveConversation(conversationId);
  }

  emitTyping(conversationId: string): void {
    this.socketService.emitTyping(conversationId);
  }

  emitStopTyping(conversationId: string): void {
    this.socketService.emitStopTyping(conversationId);
  }

  emitMarkRead(conversationId: string): void {
    this.socketService.emitMarkRead(conversationId);
  }
}
