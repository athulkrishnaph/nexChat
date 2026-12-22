import { TestBed } from '@angular/core/testing';
import { AuthStateService } from '../../../core/services/auth-state.service';
import { Conversation, Message } from '../models/chat.model';
import { ChatStateService } from './chat-state.service';

describe('ChatStateService', () => {
  let chatState: ChatStateService;
  let authState: AuthStateService;

  const conv: Conversation = {
    id: 'c1',
    isGroup: false,
    participants: [
      { id: 'u1', name: 'Alice', email: 'alice@example.com', status: 'online' },
      { id: 'u2', name: 'Bob', email: 'bob@example.com', status: 'offline' }
    ],
    unreadCount: 0,
    updatedAt: '2026-01-01T10:00:00.000Z'
  };

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({});
    authState = TestBed.inject(AuthStateService);
    chatState = TestBed.inject(ChatStateService);
    authState.setAuth(
      { id: 'u1', name: 'Alice', email: 'alice@example.com', status: 'online' },
      'token'
    );
    chatState.setConversations([conv]);
  });

  it('increments unread count for incoming message when conversation is inactive', () => {
    const incoming: Message = {
      id: 'm1',
      conversationId: 'c1',
      sender: 'u2',
      content: 'Hey Alice!',
      read: false,
      createdAt: '2026-01-01T10:05:00.000Z'
    };

    chatState.addMessage(incoming);

    expect(chatState.totalUnreadCount()).toBe(1);
    expect(chatState.conversations()[0].lastMessage?.content).toBe('Hey Alice!');
  });

  it('clears unread count when selecting active conversation', () => {
    chatState.addMessage({
      id: 'm2',
      conversationId: 'c1',
      sender: 'u2',
      content: 'Ping',
      read: false,
      createdAt: '2026-01-01T10:06:00.000Z'
    });

    expect(chatState.totalUnreadCount()).toBe(1);
    chatState.setActiveConversation('c1');
    expect(chatState.totalUnreadCount()).toBe(0);
    expect(chatState.activeMessages().length).toBe(1);
  });

  it('updates edited message and marks message deleted for everyone', () => {
    const msg: Message = {
      id: 'm3',
      conversationId: 'c1',
      sender: 'u1',
      content: 'Original',
      read: false,
      createdAt: '2026-01-01T10:07:00.000Z'
    };
    chatState.setActiveConversation('c1');
    chatState.addMessage(msg);

    chatState.updateMessage({ ...msg, content: 'Edited text', edited: true });
    expect(chatState.activeMessages()[0].content).toBe('Edited text');
    expect(chatState.activeMessages()[0].edited).toBe(true);

    chatState.markMessageDeletedForEveryone('c1', 'm3', msg);
    expect(chatState.activeMessages()[0].deletedForEveryone).toBe(true);
    expect(chatState.activeMessages()[0].content).toBe('This message was deleted');
  });

  it('removes message for me and updates conversation lastMessage', () => {
    const first: Message = {
      id: 'm4',
      conversationId: 'c1',
      sender: 'u1',
      content: 'First',
      read: false,
      createdAt: '2026-01-01T10:08:00.000Z'
    };
    const second: Message = {
      id: 'm5',
      conversationId: 'c1',
      sender: 'u2',
      content: 'Second',
      read: false,
      createdAt: '2026-01-01T10:09:00.000Z'
    };
    chatState.setActiveConversation('c1');
    chatState.setMessages('c1', [first, second]);
    chatState.upsertConversation({ ...conv, lastMessage: second });

    chatState.removeMessageForMe('c1', 'm5', first);

    expect(chatState.activeMessages().length).toBe(1);
    expect(chatState.conversations()[0].lastMessage?.id).toBe('m4');
  });

  it('removes direct conversations when a user is deleted', () => {
    chatState.setActiveConversation('c1');
    chatState.removeConversationsWithUser('u2');

    expect(chatState.conversations().length).toBe(0);
    expect(chatState.activeConversationId()).toBeNull();
  });

  it('removes a single conversation by id and clears active selection', () => {
    chatState.setActiveConversation('c1');
    chatState.removeConversation('c1');

    expect(chatState.conversations().length).toBe(0);
    expect(chatState.activeConversationId()).toBeNull();
  });

  it('does not mark own sent messages as read when current user opens conversation', () => {
    const ownSent: Message = {
      id: 'm6',
      conversationId: 'c1',
      sender: 'u1',
      content: 'Hi Bob',
      read: false,
      createdAt: '2026-01-01T10:10:00.000Z'
    };
    const fromBob: Message = {
      id: 'm7',
      conversationId: 'c1',
      sender: 'u2',
      content: 'Hi Alice',
      read: false,
      createdAt: '2026-01-01T10:11:00.000Z'
    };

    chatState.setMessages('c1', [ownSent, fromBob]);
    chatState.setActiveConversation('c1');

    chatState.markConversationRead('c1', 'u1');
    expect(chatState.activeMessages()[0].read).toBe(false);
    expect(chatState.activeMessages()[1].read).toBe(true);

    chatState.markConversationRead('c1', 'u2');
    expect(chatState.activeMessages()[0].read).toBe(true);
  });
});
