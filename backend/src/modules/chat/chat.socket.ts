import { Server as HttpServer } from 'http';
import { Server, Socket } from 'socket.io';
import { env } from '../../config/env';
import { DeviceModel } from '../../models/device.model';
import { UserModel, UserStatus } from '../../models/user.model';
import { verifyAuthToken } from '../../utils/jwt';
import * as chatService from './chat.service';
import { editEncryptedMessageSchema, sendEncryptedMessageSchema } from './chat.validation';

interface SocketUserData {
  userId: string;
  userName: string;
  deviceId?: number;
}

const onlineSocketsByUser = new Map<string, Set<string>>();
let ioInstance: Server | null = null;

const getConversationRoom = (conversationId: string): string => `conv:${conversationId}`;
const getUserRoom = (userId: string): string => `user:${userId}`;
const getUserDeviceRoom = (userId: string, deviceId: number): string =>
  `user:${userId}:device:${deviceId}`;

export interface EncryptedDeliveryEnvelope {
  recipientId: string;
  recipientDeviceId: number;
  message: Record<string, unknown>;
}

export const emitEncryptedDeliveries = (
  deliveries: EncryptedDeliveryEnvelope[],
  participantIds: string[]
): void => {
  if (!ioInstance) {
    return;
  }

  const emittedUserIds = new Set<string>();
  for (const delivery of deliveries) {
    ioInstance
      .to(getUserDeviceRoom(delivery.recipientId, delivery.recipientDeviceId))
      .emit('message:new', delivery.message);
    emittedUserIds.add(delivery.recipientId);
  }

  // Also ensure any sender sockets on unregistered/other sessions are notified if needed
  for (const pid of participantIds) {
    if (!emittedUserIds.has(pid)) {
      ioInstance.to(getUserRoom(pid)).emit('conversation:activity');
    }
  }
};

export const emitEncryptedMessageUpdated = (
  deliveries: EncryptedDeliveryEnvelope[]
): void => {
  if (!ioInstance) {
    return;
  }

  for (const delivery of deliveries) {
    ioInstance
      .to(getUserDeviceRoom(delivery.recipientId, delivery.recipientDeviceId))
      .emit('message:updated', delivery.message);
  }
};

export const emitMessageDeleted = (
  participantIds: string[],
  payload: {
    conversationId: string;
    messageId: string;
    clientMessageId?: string;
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

export const emitConversationCreated = (
  participantIds: string[],
  conversation: unknown
): void => {
  if (!ioInstance) {
    return;
  }

  for (const participantId of participantIds) {
    ioInstance.to(getUserRoom(participantId)).emit('conversation:created', conversation);
  }
};

export const emitConversationUpdated = (
  participantIds: string[],
  conversation: unknown
): void => {
  if (!ioInstance) {
    return;
  }

  for (const participantId of participantIds) {
    ioInstance.to(getUserRoom(participantId)).emit('conversation:updated', conversation);
  }
};

export const emitDeviceRevoked = (userId: string, deviceId: number): void => {
  if (!ioInstance) {
    return;
  }

  ioInstance.to(getUserRoom(userId)).emit('keys:device-revoked', { userId, deviceId });
  ioInstance.to(getUserDeviceRoom(userId, deviceId)).disconnectSockets(true);
  ioInstance.emit('user:devices-updated', { userId });
};

export const emitUserDevicesUpdated = (userId: string, devices: unknown[]): void => {
  if (!ioInstance) {
    return;
  }

  ioInstance.emit('user:devices-updated', { userId, devices });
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
      const rawDeviceId = socket.handshake.auth?.deviceId;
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

      let deviceId: number | undefined;
      if (rawDeviceId !== undefined && rawDeviceId !== null) {
        const parsed = Number(rawDeviceId);
        if (Number.isInteger(parsed) && parsed >= 1) {
          const device = await DeviceModel.findOne({ userId: user._id, deviceId: parsed }).select(
            'status'
          );
          if (device?.status === 'revoked') {
            return next(new Error('Device revoked'));
          }
          deviceId = parsed;
        }
      }

      (socket.data as SocketUserData) = {
        userId: user.id,
        userName: user.name,
        deviceId
      };

      next();
    } catch {
      next(new Error('Invalid or expired token'));
    }
  });

  io.on('connection', async (socket: Socket) => {
    const { userId, userName, deviceId } = socket.data as SocketUserData;

    socket.join(getUserRoom(userId));
    if (deviceId !== undefined) {
      socket.join(getUserDeviceRoom(userId, deviceId));
    }

    const userSockets = onlineSocketsByUser.get(userId) ?? new Set<string>();
    const wasOffline = userSockets.size === 0;
    userSockets.add(socket.id);
    onlineSocketsByUser.set(userId, userSockets);

    if (wasOffline) {
      await UserModel.findByIdAndUpdate(userId, { status: 'online' });
      socket.broadcast.emit('user:status', { userId, status: 'online' });
    }

    socket.emit('users:online', Array.from(onlineSocketsByUser.keys()));

    socket.on('device:register-socket', async (payload: { deviceId?: number }) => {
      const nextDeviceId = Number(payload?.deviceId);
      if (!Number.isInteger(nextDeviceId) || nextDeviceId < 1) {
        return;
      }
      const device = await DeviceModel.findOne({ userId, deviceId: nextDeviceId }).select('status');
      if (!device || device.status === 'revoked') {
        socket.emit('keys:device-revoked', { userId, deviceId: nextDeviceId });
        return;
      }
      (socket.data as SocketUserData).deviceId = nextDeviceId;
      await socket.join(getUserDeviceRoom(userId, nextDeviceId));
    });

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
      async (
        payload: unknown,
        ack?: (res: { ok: boolean; message?: unknown; error?: string; code?: string }) => void
      ) => {
        const parsed = sendEncryptedMessageSchema.safeParse(payload);
        if (!parsed.success || !parsed.data.conversationId) {
          ack?.({
            ok: false,
            error: parsed.success
              ? 'conversationId is required.'
              : parsed.error.issues[0]?.message ?? 'Invalid encrypted message payload.'
          });
          return;
        }

        try {
          const { message, deliveries, participantIds } =
            await chatService.createEncryptedMessage(
              parsed.data.conversationId,
              userId,
              parsed.data
            );
          emitEncryptedDeliveries(deliveries, participantIds);
          ack?.({ ok: true, message });
        } catch (err) {
          const errorObj = err as {
            message?: string;
            errors?: Array<{ message?: string }>;
          };
          const staleMatch = errorObj?.errors?.[0]?.message?.startsWith('STALE_DEVICE:')
            ? 'STALE_DEVICE'
            : undefined;
          ack?.({
            ok: false,
            error: errorObj?.message ?? 'Failed to send encrypted message.',
            code: staleMatch
          });
        }
      }
    );

    socket.on(
      'message:edit',
      async (
        payload: { conversationId?: string; messageId?: string; senderDeviceId?: number; envelopes?: unknown },
        ack?: (res: { ok: boolean; message?: unknown; error?: string }) => void
      ) => {
        if (!payload?.conversationId || !payload?.messageId) {
          ack?.({ ok: false, error: 'conversationId and messageId are required.' });
          return;
        }
        const parsed = editEncryptedMessageSchema.safeParse({
          senderDeviceId: payload.senderDeviceId,
          envelopes: payload.envelopes
        });
        if (!parsed.success) {
          ack?.({ ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid encrypted edit payload.' });
          return;
        }
        try {
          const { message, deliveries } = await chatService.editEncryptedMessage(
            payload.conversationId,
            payload.messageId,
            userId,
            parsed.data
          );
          emitEncryptedMessageUpdated(deliveries);
          ack?.({ ok: true, message });
        } catch (err) {
          ack?.({
            ok: false,
            error: (err as { message?: string })?.message ?? 'Failed to edit encrypted message.'
          });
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
            scope,
            (socket.data as SocketUserData).deviceId
          );
          if (result.scope === 'everyone') {
            emitMessageDeleted(result.participantIds, {
              conversationId: result.conversationId,
              messageId: result.messageId,
              clientMessageId: result.clientMessageId,
              scope: 'everyone',
              message: result.message
            });
          }
        } catch {
          // Ignore delete errors on fire-and-forget socket events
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
