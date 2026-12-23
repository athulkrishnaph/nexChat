import { Response } from 'express';
import { AuthenticatedRequest } from '../../middleware/auth.middleware';
import { ApiError } from '../../utils/api-error';
import { asyncHandler } from '../../utils/async-handler';
import * as chatService from './chat.service';
import {
  emitConversationCreated,
  emitConversationDeleted,
  emitConversationUpdated,
  emitEncryptedDeliveries,
  emitEncryptedMessageUpdated,
  emitMessageDeleted,
  emitReadReceipt
} from './chat.socket';
import {
  AddGroupMembersInput,
  BulkDeleteMessagesInput,
  CreateConversationInput,
  EditEncryptedMessageInput,
  SendEncryptedMessageInput,
  UpdateGroupAdminInput,
  UpdateGroupInput
} from './chat.validation';

const parseDeviceId = (req: AuthenticatedRequest): number | undefined => {
  const raw = req.query.deviceId ?? req.headers['x-device-id'];
  if (raw === undefined) {
    return undefined;
  }
  const num = Number(raw);
  return Number.isInteger(num) && num >= 1 ? num : undefined;
};

export const getConversations = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    const conversations = await chatService.getUserConversations(
      req.userId!,
      parseDeviceId(req)
    );
    res.status(200).json({ conversations });
  }
);

export const createOrGetConversation = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    const body = req.body as CreateConversationInput;
    const conversation = await chatService.createOrGetConversation(
      req.userId!,
      body,
      parseDeviceId(req)
    );
    if (body.isGroup) {
      const participants = (conversation as { participants?: Array<{ id?: string }> }).participants ?? [];
      const participantIds = participants
        .map((p) => p.id)
        .filter((id): id is string => Boolean(id));
      emitConversationCreated(participantIds, conversation);
    }
    res.status(200).json({ conversation });
  }
);

export const getMessages = asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const conversationId = String(req.params.conversationId ?? req.params.id);
  const messages = await chatService.getMessages(
    conversationId,
    req.userId!,
    parseDeviceId(req)
  );
  res.status(200).json({ messages });
});

export const sendMessage = asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const body = req.body as SendEncryptedMessageInput;
  const conversationId = String(req.params.id ?? body.conversationId ?? '');
  if (!conversationId) {
    throw new ApiError(400, 'conversationId is required.');
  }

  const { message, deliveries, participantIds } = await chatService.createEncryptedMessage(
    conversationId,
    req.userId!,
    body
  );

  emitEncryptedDeliveries(deliveries, participantIds);
  res.status(201).json({ message });
});

export const uploadEncryptedAttachment = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    const file = req.file;
    if (!file) {
      throw new ApiError(400, 'Encrypted file payload is required.');
    }

    const attachment = await chatService.uploadEncryptedAttachmentBlob(
      String(req.params.id),
      req.userId!,
      file
    );

    res.status(201).json({ attachment });
  }
);

export const editMessage = asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const { message, deliveries } = await chatService.editEncryptedMessage(
    String(req.params.id),
    String(req.params.messageId),
    req.userId!,
    req.body as EditEncryptedMessageInput
  );

  emitEncryptedMessageUpdated(deliveries);
  res.status(200).json({ message });
});

export const deleteMessage = asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const scope: chatService.DeleteMessageScope =
    req.query.scope === 'everyone' ? 'everyone' : 'me';

  const result = await chatService.deleteMessage(
    String(req.params.id),
    String(req.params.messageId),
    req.userId!,
    scope,
    parseDeviceId(req)
  );

  if (result.scope === 'everyone') {
    emitMessageDeleted(result.participantIds, {
      conversationId: result.conversationId,
      messageId: result.messageId,
      clientMessageId: result.clientMessageId,
      scope: 'everyone',
      message: result.message
    });
    res.status(200).json({
      scope: 'everyone',
      conversationId: result.conversationId,
      messageId: result.messageId,
      clientMessageId: result.clientMessageId,
      message: result.message
    });
    return;
  }

  res.status(200).json(result);
});

export const bulkDeleteMessages = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    const { messageIds, scope } = req.body as BulkDeleteMessagesInput;
    const result = await chatService.bulkDeleteMessages(
      String(req.params.id),
      messageIds,
      req.userId!,
      scope,
      parseDeviceId(req)
    );

    if (result.scope === 'everyone') {
      for (const msg of result.messages) {
        const msgObj = msg as Record<string, unknown>;
        emitMessageDeleted(result.participantIds, {
          conversationId: result.conversationId,
          messageId: String(msgObj.id),
          clientMessageId: msgObj.clientMessageId ? String(msgObj.clientMessageId) : undefined,
          scope: 'everyone',
          message: msg
        });
      }
    }

    res.status(200).json(result);
  }
);

export const markAsRead = asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const conversationId = String(req.params.id);
  const { modifiedCount, participantIds } = await chatService.markConversationRead(
    conversationId,
    req.userId!
  );
  if (modifiedCount > 0) {
    emitReadReceipt(conversationId, req.userId!, participantIds);
  }
  res.status(200).json({ message: 'Conversation marked as read.' });
});

export const updateGroupInfo = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    const conversationId = String(req.params.id);
    const { conversation, participantIds } = await chatService.updateGroupInfo(
      conversationId,
      req.userId!,
      req.body as UpdateGroupInput
    );
    emitConversationUpdated(participantIds, conversation);
    res.status(200).json({ conversation });
  }
);

export const uploadGroupIcon = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    const file = req.file;
    if (!file) {
      throw new ApiError(400, 'Group icon image is required.');
    }

    const conversationId = String(req.params.id);
    const { conversation, participantIds } = await chatService.uploadGroupIcon(
      conversationId,
      req.userId!,
      file
    );
    emitConversationUpdated(participantIds, conversation);
    res.status(200).json({ conversation });
  }
);

export const addGroupMembers = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    const conversationId = String(req.params.id);
    const { conversation, participantIds } = await chatService.addGroupMembers(
      conversationId,
      req.userId!,
      req.body as AddGroupMembersInput
    );
    emitConversationUpdated(participantIds, conversation);
    res.status(200).json({ conversation });
  }
);

export const removeGroupMember = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    const conversationId = String(req.params.id);
    const { conversation, participantIds, removedUserId } =
      await chatService.removeGroupMember(
        conversationId,
        req.userId!,
        String(req.params.memberId)
      );
    emitConversationUpdated(participantIds, conversation);
    emitConversationDeleted([removedUserId], conversationId);
    res.status(200).json({ conversation });
  }
);

export const updateGroupAdmin = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    const conversationId = String(req.params.id);
    const { conversation, participantIds } = await chatService.updateGroupAdmin(
      conversationId,
      req.userId!,
      String(req.params.memberId),
      req.body as UpdateGroupAdminInput
    );
    emitConversationUpdated(participantIds, conversation);
    res.status(200).json({ conversation });
  }
);

export const deleteConversation = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    const conversationId = String(req.params.id);
    const { participantIds, remainingParticipantIds, updatedGroup } =
      await chatService.deleteConversation(conversationId, req.userId!);
    emitConversationDeleted(participantIds, conversationId);
    if (updatedGroup && remainingParticipantIds.length > 0) {
      emitConversationUpdated(remainingParticipantIds, updatedGroup);
    }
    res.status(200).json({ message: 'Conversation deleted successfully.', conversationId });
  }
);
