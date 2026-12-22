import { Response } from 'express';
import { AuthenticatedRequest } from '../../middleware/auth.middleware';
import { asyncHandler } from '../../utils/async-handler';
import {
  emitConversationDeleted,
  emitMessageDeleted,
  emitMessageUpdated,
  emitNewMessage,
  emitReadReceipt
} from './chat.socket';
import * as chatService from './chat.service';
import {
  BulkDeleteMessagesInput,
  CreateConversationInput,
  EditMessageInput,
  ForwardMessagesInput,
  SendMessageInput
} from './chat.validation';

export const getConversations = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    const conversations = await chatService.getUserConversations(req.userId!);
    res.status(200).json({ conversations });
  }
);

export const createOrGetConversation = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    const conversation = await chatService.createOrGetConversation(
      req.userId!,
      req.body as CreateConversationInput
    );
    res.status(200).json({ conversation });
  }
);

export const getMessages = asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const messages = await chatService.getMessages(String(req.params.id), req.userId!);
  res.status(200).json({ messages });
});

export const sendMessage = asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const { content } = req.body as SendMessageInput;
  const { message, participantIds } = await chatService.createMessage(
    String(req.params.id),
    req.userId!,
    content
  );

  emitNewMessage(participantIds, message);
  res.status(201).json({ message });
});

export const sendAttachments = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    const files = (req.files as Express.Multer.File[] | undefined) ?? [];
    const content = typeof req.body?.content === 'string' ? req.body.content : '';

    const { message, participantIds } = await chatService.createMediaMessage(
      String(req.params.id),
      req.userId!,
      files,
      content
    );

    emitNewMessage(participantIds, message);
    res.status(201).json({ message });
  }
);

export const editMessage = asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const { content } = req.body as EditMessageInput;
  const { message, participantIds } = await chatService.editMessage(
    String(req.params.id),
    String(req.params.messageId),
    req.userId!,
    content
  );

  emitMessageUpdated(participantIds, message);
  res.status(200).json({ message });
});

export const deleteMessage = asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const scope: chatService.DeleteMessageScope =
    req.query.scope === 'everyone' ? 'everyone' : 'me';

  const result = await chatService.deleteMessage(
    String(req.params.id),
    String(req.params.messageId),
    req.userId!,
    scope
  );

  if (result.scope === 'everyone') {
    emitMessageDeleted(result.participantIds, {
      conversationId: result.conversationId,
      messageId: result.messageId,
      scope: 'everyone',
      message: result.message
    });
    res.status(200).json({
      scope: 'everyone',
      conversationId: result.conversationId,
      messageId: result.messageId,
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
      scope
    );

    if (result.scope === 'everyone') {
      for (const msg of result.messages) {
        const msgId = String((msg as Record<string, unknown>).id);
        emitMessageDeleted(result.participantIds, {
          conversationId: result.conversationId,
          messageId: msgId,
          scope: 'everyone',
          message: msg
        });
      }
    }

    res.status(200).json(result);
  }
);

export const forwardMessages = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    const { messageIds, targetUserIds } = req.body as ForwardMessagesInput;
    const result = await chatService.forwardMessages(
      req.userId!,
      messageIds,
      targetUserIds
    );

    for (const evt of result.emittedEvents) {
      emitNewMessage(evt.participantIds, evt.message);
    }

    res.status(201).json({
      conversations: result.conversations,
      forwardedCount: result.forwardedCount
    });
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

export const deleteConversation = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    const conversationId = String(req.params.id);
    const { participantIds } = await chatService.deleteConversation(conversationId, req.userId!);
    emitConversationDeleted(participantIds, conversationId);
    res.status(200).json({ message: 'Conversation deleted successfully.', conversationId });
  }
);
