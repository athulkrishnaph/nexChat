import { Server as HttpServer } from 'http';
import { Server, Socket } from 'socket.io';
import { env } from '../../config/env';
import { UserModel, UserStatus } from '../../models/user.model';
import { verifyAuthToken } from '../../utils/jwt';
import * as chatService from './chat.service';

interface SocketUserData {
  userId: string;
  userName: string;
}

const onlineSocketsByUser = new Map<string, Set<string>>();
let ioInstance: Server | null = null;

const getConversationRoom = (conversationId: string): string => `conv:${conversationId}`;
const getUserRoom = (userId: string): string => `user:${userId}`;

export const emitNewMessage = (participantIds: string[], message: unknown): void => {
  if (!ioInstance) {
    return;
  }

  for (const participantId of participantIds) {
    ioInstance.to(getUserRoom(participantId)).emit('message:new', message);
  }
};

export const emitMessageUpdated = (participantIds: string[], message: unknown): void => {
  if (!ioInstance) {
    return;
  }

  for (const participantId of participantIds) {
    ioInstance.to(getUserRoom(participantId)).emit('message:updated', message);
  }
};

export const emitMessageDeleted = (
  participantIds: string[],
  payload: {
    conversationId: string;
    messageId: string;
    scope: 'everyone';
    message: unknown;
  }
): void => {
  if (!ioInstance) {
    return;
  }

  for (const participantId of participantIds) {
    ioInstance.to(getUserRoom(participantId)).emit('message:deleted', payload);
  }
};

export const emitReadReceipt = (
  conversationId: string,
  readerId: string,
  participantIds: string[] = []
): void => {
  if (!ioInstance) {
    return;
  }

  const payload = { conversationId, readerId };
  if (participantIds.length > 0) {
    for (const participantId of participantIds) {
      ioInstance.to(getUserRoom(participantId)).emit('message:read', payload);
    }
    return;
  }

  ioInstance.to(getConversationRoom(conversationId)).emit('message:read', payload);
};

export const emitUserStatus = (
  userId: string,
  status: UserStatus,
  lastSeen?: string
): void => {
  if (!ioInstance) {
    return;
  }

  ioInstance.emit('user:status', {
    userId,
    status,
    lastSeen
  });
};

export const emitUserActivityStatus = (
  userId: string,
  showActivityStatus: boolean
): void => {
  if (!ioInstance) {
    return;
  }

  ioInstance.emit('user:activity-status', {
    userId,
    showActivityStatus
  });
};

export const emitUserDeleted = (userId: string): void => {
  if (!ioInstance) {
    return;
  }

  onlineSocketsByUser.delete(userId);
  ioInstance.to(getUserRoom(userId)).disconnectSockets(true);
  ioInstance.emit('user:deleted', { userId });
};

export const emitConversationDeleted = (
  participantIds: string[],
  conversationId: string
): void => {
  if (!ioInstance) {
    return;
  }

  for (const participantId of participantIds) {
    ioInstance.to(getUserRoom(participantId)).emit('conversation:deleted', { conversationId });
  }
};

export const initSocketServer = (httpServer: HttpServer): Server => {
  const io = new Server(httpServer, {
    cors: {
      origin: env.clientUrl || true,
      credentials: true
    }
  });

  ioInstance = io;

  io.use(async (socket, next) => {
    try {
      const authToken = socket.handshake.auth?.token as string | undefined;
      const headerToken = socket.handshake.headers.authorization?.replace(/^Bearer\s+/i, '');
      const token = authToken || headerToken;

      if (!token) {
        return next(new Error('Authentication required'));
      }

      const payload = verifyAuthToken(token);
      const user = await UserModel.findById(payload.sub).select('name status');
      if (!user) {
        return next(new Error('User not found'));
      }

      (socket.data as SocketUserData) = {
        userId: user.id,
        userName: user.name
      };

      next();
    } catch {
      next(new Error('Invalid or expired token'));
    }
  });

  io.on('connection', async (socket: Socket) => {
    const { userId, userName } = socket.data as SocketUserData;

    socket.join(getUserRoom(userId));

    const userSockets = onlineSocketsByUser.get(userId) ?? new Set<string>();
    const wasOffline = userSockets.size === 0;
    userSockets.add(socket.id);
    onlineSocketsByUser.set(userId, userSockets);

    if (wasOffline) {
      await UserModel.findByIdAndUpdate(userId, { status: 'online' });
      socket.broadcast.emit('user:status', { userId, status: 'online' });
    }

    socket.emit('users:online', Array.from(onlineSocketsByUser.keys()));

    socket.on('conversation:join', async (payload: { conversationId?: string }) => {
      if (!payload?.conversationId) {
        return;
      }
      try {
        await chatService.ensureConversationMember(payload.conversationId, userId);
        await socket.join(getConversationRoom(payload.conversationId));
      } catch {
        // Ignore unauthorized or invalid conversation joins
      }
    });

    socket.on('conversation:leave', async (payload: { conversationId?: string }) => {
      if (!payload?.conversationId) {
        return;
      }
      await socket.leave(getConversationRoom(payload.conversationId));
    });

    socket.on(
      'message:send',
      async (payload: { conversationId?: string; content?: string }) => {
        if (!payload?.conversationId || !payload?.content?.trim()) {
          return;
        }
        try {
          const { message, participantIds } = await chatService.createMessage(
            payload.conversationId,
            userId,
            payload.content
          );
          emitNewMessage(participantIds, message);
        } catch (err) {
          console.error('Socket message:send failed:', err);
        }
      }
    );

    socket.on(
      'message:edit',
      async (payload: { conversationId?: string; messageId?: string; content?: string }) => {
        if (!payload?.conversationId || !payload?.messageId || !payload?.content?.trim()) {
          return;
        }
        try {
          const { message, participantIds } = await chatService.editMessage(
            payload.conversationId,
            payload.messageId,
            userId,
            payload.content
          );
          emitMessageUpdated(participantIds, message);
        } catch (err) {
          console.error('Socket message:edit failed:', err);
        }
      }
    );

    socket.on(
      'message:delete',
      async (payload: {
        conversationId?: string;
        messageId?: string;
        scope?: chatService.DeleteMessageScope;
      }) => {
        if (!payload?.conversationId || !payload?.messageId) {
          return;
        }
        const scope = payload.scope === 'everyone' ? 'everyone' : 'me';
        try {
          const result = await chatService.deleteMessage(
            payload.conversationId,
            payload.messageId,
            userId,
            scope
          );
          if (result.scope === 'everyone') {
            emitMessageDeleted(result.participantIds, {
              conversationId: result.conversationId,
              messageId: result.messageId,
              scope: 'everyone',
              message: result.message
            });
          }
        } catch (err) {
          console.error('Socket message:delete failed:', err);
        }
      }
    );

    socket.on('typing:start', (payload: { conversationId?: string }) => {
      if (!payload?.conversationId) {
        return;
      }
      socket.to(getConversationRoom(payload.conversationId)).emit('typing:start', {
        conversationId: payload.conversationId,
        userId,
        userName
      });
    });

    socket.on('typing:stop', (payload: { conversationId?: string }) => {
      if (!payload?.conversationId) {
        return;
      }
      socket.to(getConversationRoom(payload.conversationId)).emit('typing:stop', {
        conversationId: payload.conversationId,
        userId,
        userName
      });
    });

    socket.on('message:read', async (payload: { conversationId?: string }) => {
      if (!payload?.conversationId) {
        return;
      }
      try {
        const { modifiedCount, participantIds } = await chatService.markConversationRead(
          payload.conversationId,
          userId
        );
        if (modifiedCount > 0) {
          emitReadReceipt(payload.conversationId, userId, participantIds);
        }
      } catch {
        // Ignore unauthorized or invalid read receipts
      }
    });

    socket.on('disconnect', async () => {
      const sockets = onlineSocketsByUser.get(userId);
      if (!sockets) {
        return;
      }

      sockets.delete(socket.id);
      if (sockets.size === 0) {
        onlineSocketsByUser.delete(userId);
        const lastSeen = new Date();
        await UserModel.findByIdAndUpdate(userId, { status: 'offline', lastSeen });
        io.emit('user:status', {
          userId,
          status: 'offline',
          lastSeen: lastSeen.toISOString()
        });
      }
    });
  });

  return io;
};
