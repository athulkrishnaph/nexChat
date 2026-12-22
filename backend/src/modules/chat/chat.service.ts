import { Types } from 'mongoose';
import {
  CloudinaryResourceType,
  uploadBufferToCloudinary
} from '../../config/cloudinary';
import { ConversationModel, IConversation } from '../../models/conversation.model';
import { AttachmentType, IAttachment, MessageModel } from '../../models/message.model';
import { UserModel } from '../../models/user.model';
import { ApiError } from '../../utils/api-error';
import { CreateConversationInput } from './chat.validation';

export type DeleteMessageScope = 'me' | 'everyone';

const populateConversation = async (conversation: IConversation) => {
  await conversation.populate([
    { path: 'participants', select: 'name email avatar bio status showActivityStatus lastSeen' },
    {
      path: 'lastMessage',
      populate: { path: 'sender', select: 'name email avatar status showActivityStatus' }
    }
  ]);
  return conversation;
};

export const ensureConversationMember = async (conversationId: string, userId: string) => {
  const conversation = await ConversationModel.findById(conversationId);
  if (!conversation) {
    throw new ApiError(404, 'Conversation not found.');
  }

  const isMember = conversation.participants.some((id) => String(id) === userId);
  if (!isMember) {
    throw new ApiError(403, 'You do not have access to this conversation.');
  }

  return conversation;
};

const getLatestVisibleMessage = async (conversationId: Types.ObjectId, userObjectId: Types.ObjectId) => {
  const msg = await MessageModel.findOne({
    conversationId,
    deletedFor: { $ne: userObjectId }
  })
    .sort({ createdAt: -1 })
    .populate('sender', 'name email avatar status');

  return msg ? msg.toJSON() : null;
};

export const getUserConversations = async (userId: string) => {
  const userObjectId = new Types.ObjectId(userId);
  const conversations = await ConversationModel.find({
    participants: userObjectId,
    deletedFor: { $ne: userObjectId }
  })
    .sort({ updatedAt: -1 })
    .populate([
      { path: 'participants', select: 'name email avatar bio status showActivityStatus lastSeen' },
      {
        path: 'lastMessage',
        populate: { path: 'sender', select: 'name email avatar status showActivityStatus' }
      }
    ]);

  const convIds = conversations.map((c) => c._id);

  const unreadAgg = await MessageModel.aggregate<{ _id: Types.ObjectId; count: number }>([
    {
      $match: {
        conversationId: { $in: convIds },
        sender: { $ne: userObjectId },
        readBy: { $ne: userObjectId },
        deletedFor: { $ne: userObjectId },
        deletedForEveryone: { $ne: true }
      }
    },
    {
      $group: {
        _id: '$conversationId',
        count: { $sum: 1 }
      }
    }
  ]);

  const unreadMap = new Map(unreadAgg.map((row) => [String(row._id), row.count]));

  return Promise.all(
    conversations.map(async (conv) => {
      const json = conv.toJSON() as Record<string, unknown>;
      const rawLastMsg = conv.lastMessage as unknown as { deletedFor?: Types.ObjectId[] } | null;
      const isLastHiddenForUser =
        rawLastMsg?.deletedFor?.some((id) => String(id) === userId) ?? false;

      if (isLastHiddenForUser) {
        json.lastMessage = await getLatestVisibleMessage(conv._id as Types.ObjectId, userObjectId);
      }

      return {
        ...json,
        unreadCount: unreadMap.get(conv.id) ?? 0
      };
    })
  );
};

export const createOrGetConversation = async (
  currentUserId: string,
  input: CreateConversationInput
) => {
  if (input.isGroup && input.participantIds?.length) {
    const uniqueIds = Array.from(new Set([currentUserId, ...input.participantIds]));
    const conversation = await ConversationModel.create({
      participants: uniqueIds,
      isGroup: true,
      name: input.name || 'Group Chat'
    });
    await populateConversation(conversation);
    return { ...conversation.toJSON(), unreadCount: 0 };
  }

  if (!input.participantId) {
    throw new ApiError(400, 'participantId is required to start a conversation.');
  }

  if (input.participantId === currentUserId) {
    throw new ApiError(400, 'Cannot create a conversation with yourself.');
  }

  const targetUser = await UserModel.findById(input.participantId);
  if (!targetUser) {
    throw new ApiError(404, 'Recipient user not found.');
  }

  let conversation = await ConversationModel.findOne({
    isGroup: false,
    participants: { $all: [currentUserId, input.participantId], $size: 2 }
  });

  if (!conversation) {
    conversation = await ConversationModel.create({
      participants: [currentUserId, input.participantId],
      isGroup: false
    });
  } else if (conversation.deletedFor.some((id) => String(id) === currentUserId)) {
    conversation.deletedFor = conversation.deletedFor.filter(
      (id) => String(id) !== currentUserId
    );
    await conversation.save();
  }

  await populateConversation(conversation);

  const userObjectId = new Types.ObjectId(currentUserId);
  const convJson = conversation.toJSON() as unknown as {
    id: string;
    lastMessage?: unknown;
  };
  const rawLastMsg = conversation.lastMessage as unknown as { deletedFor?: Types.ObjectId[] } | null;
  if (rawLastMsg?.deletedFor?.some((id) => String(id) === currentUserId)) {
    convJson.lastMessage = await getLatestVisibleMessage(
      conversation._id as Types.ObjectId,
      userObjectId
    );
  }

  const unreadCount = await MessageModel.countDocuments({
    conversationId: conversation._id,
    sender: { $ne: userObjectId },
    readBy: { $ne: userObjectId },
    deletedFor: { $ne: userObjectId },
    deletedForEveryone: { $ne: true }
  });

  return { ...convJson, id: conversation.id, unreadCount };
};

export const getMessages = async (conversationId: string, userId: string) => {
  await ensureConversationMember(conversationId, userId);

  const userObjectId = new Types.ObjectId(userId);
  const messages = await MessageModel.find({
    conversationId,
    deletedFor: { $ne: userObjectId }
  })
    .sort({ createdAt: 1 })
    .populate('sender', 'name email avatar status');

  return messages.map((msg) => msg.toJSON());
};

export const createMessage = async (
  conversationId: string,
  senderId: string,
  content: string,
  attachments: IAttachment[] = [],
  forwarded = false
) => {
  const conversation = await ensureConversationMember(conversationId, senderId);
  const trimmedContent = content.trim();

  if (!trimmedContent && attachments.length === 0) {
    throw new ApiError(400, 'Message text or an attachment is required.');
  }

  const message = await MessageModel.create({
    conversationId: conversation._id,
    sender: new Types.ObjectId(senderId),
    content: trimmedContent,
    attachments,
    forwarded,
    readBy: []
  });

  conversation.lastMessage = message._id as Types.ObjectId;
  conversation.deletedFor = [];
  await conversation.save();

  await message.populate('sender', 'name email avatar status');

  return {
    message: message.toJSON(),
    participantIds: conversation.participants.map(String)
  };
};

const resolveAttachmentKinds = (
  mimeType: string
): { attachmentType: AttachmentType; resourceType: CloudinaryResourceType } => {
  if (mimeType.startsWith('image/')) {
    return { attachmentType: 'image', resourceType: 'image' };
  }
  if (mimeType.startsWith('video/')) {
    return { attachmentType: 'video', resourceType: 'video' };
  }
  return { attachmentType: 'document', resourceType: 'raw' };
};

export const createMediaMessage = async (
  conversationId: string,
  senderId: string,
  files: Express.Multer.File[],
  content = ''
) => {
  await ensureConversationMember(conversationId, senderId);

  if (files.length === 0) {
    throw new ApiError(400, 'Please select at least one file to share.');
  }

  const attachments: IAttachment[] = await Promise.all(
    files.map(async (file) => {
      const { attachmentType, resourceType } = resolveAttachmentKinds(file.mimetype);
      const uploaded = await uploadBufferToCloudinary(file.buffer, {
        folder: `nexchat/chat/${conversationId}`,
        resourceType,
        fileName: file.originalname
      });

      return {
        url: uploaded.url,
        publicId: uploaded.publicId,
        type: attachmentType,
        name: file.originalname,
        mimeType: file.mimetype,
        size: uploaded.bytes || file.size
      };
    })
  );

  return createMessage(conversationId, senderId, content, attachments);
};

export const editMessage = async (
  conversationId: string,
  messageId: string,
  userId: string,
  content: string
) => {
  const conversation = await ensureConversationMember(conversationId, userId);

  const message = await MessageModel.findOne({
    _id: messageId,
    conversationId: conversation._id
  });

  if (!message) {
    throw new ApiError(404, 'Message not found.');
  }

  if (String(message.sender) !== userId) {
    throw new ApiError(403, 'You can only edit your own messages.');
  }

  if (message.deletedForEveryone) {
    throw new ApiError(400, 'Deleted messages cannot be edited.');
  }

  message.content = content.trim();
  message.edited = true;
  message.editedAt = new Date();
  await message.save();
  await message.populate('sender', 'name email avatar status');

  return {
    message: message.toJSON(),
    participantIds: conversation.participants.map(String)
  };
};

export const deleteMessage = async (
  conversationId: string,
  messageId: string,
  userId: string,
  scope: DeleteMessageScope
) => {
  const conversation = await ensureConversationMember(conversationId, userId);
  const userObjectId = new Types.ObjectId(userId);

  const message = await MessageModel.findOne({
    _id: messageId,
    conversationId: conversation._id
  });

  if (!message) {
    throw new ApiError(404, 'Message not found.');
  }

  if (scope === 'everyone') {
    if (String(message.sender) !== userId) {
      throw new ApiError(403, 'You can only delete your own messages for everyone.');
    }

    message.deletedForEveryone = true;
    message.deletedAt = new Date();
    message.content = 'This message was deleted';
    message.attachments = [];
    message.edited = false;
    await message.save();
    await message.populate('sender', 'name email avatar status');

    return {
      scope: 'everyone' as const,
      conversationId,
      messageId,
      message: message.toJSON(),
      participantIds: conversation.participants.map(String)
    };
  }

  await MessageModel.updateOne(
    { _id: message._id },
    { $addToSet: { deletedFor: userObjectId } }
  );

  const lastMessage = await getLatestVisibleMessage(conversation._id as Types.ObjectId, userObjectId);

  return {
    scope: 'me' as const,
    conversationId,
    messageId,
    lastMessage
  };
};

export const bulkDeleteMessages = async (
  conversationId: string,
  messageIds: string[],
  userId: string,
  scope: DeleteMessageScope
) => {
  const conversation = await ensureConversationMember(conversationId, userId);
  const userObjectId = new Types.ObjectId(userId);

  const messages = await MessageModel.find({
    _id: { $in: messageIds },
    conversationId: conversation._id
  });

  if (messages.length === 0) {
    throw new ApiError(404, 'No matching messages found.');
  }

  if (scope === 'everyone') {
    const hasUnauthorized = messages.some((msg) => String(msg.sender) !== userId);
    if (hasUnauthorized) {
      throw new ApiError(403, 'You can only delete your own messages for everyone.');
    }

    const now = new Date();
    await MessageModel.updateMany(
      { _id: { $in: messages.map((m) => m._id) } },
      {
        $set: {
          deletedForEveryone: true,
          deletedAt: now,
          content: 'This message was deleted',
          attachments: [],
          edited: false,
          forwarded: false
        }
      }
    );

    const updatedMessages = await MessageModel.find({
      _id: { $in: messages.map((m) => m._id) }
    }).populate('sender', 'name email avatar status');

    return {
      scope: 'everyone' as const,
      conversationId,
      messageIds: updatedMessages.map((m) => m.id),
      messages: updatedMessages.map((m) => m.toJSON()),
      participantIds: conversation.participants.map(String)
    };
  }

  await MessageModel.updateMany(
    { _id: { $in: messages.map((m) => m._id) } },
    { $addToSet: { deletedFor: userObjectId } }
  );

  const lastMessage = await getLatestVisibleMessage(
    conversation._id as Types.ObjectId,
    userObjectId
  );

  return {
    scope: 'me' as const,
    conversationId,
    messageIds: messages.map((m) => m.id),
    lastMessage
  };
};

export const forwardMessages = async (
  senderId: string,
  messageIds: string[],
  targetUserIds: string[]
) => {
  const userObjectId = new Types.ObjectId(senderId);

  const sourceMessages = await MessageModel.find({
    _id: { $in: messageIds },
    deletedFor: { $ne: userObjectId },
    deletedForEveryone: { $ne: true }
  }).sort({ createdAt: 1 });

  if (sourceMessages.length === 0) {
    throw new ApiError(400, 'No valid messages available to forward.');
  }

  const sourceConversationIds = Array.from(
    new Set(sourceMessages.map((m) => String(m.conversationId)))
  );
  await Promise.all(
    sourceConversationIds.map((convId) => ensureConversationMember(convId, senderId))
  );

  const uniqueTargetUserIds = Array.from(
    new Set(targetUserIds.filter((id) => id !== senderId))
  );
  if (uniqueTargetUserIds.length === 0) {
    throw new ApiError(400, 'Please select at least one valid recipient.');
  }

  const emittedEvents: Array<{ participantIds: string[]; message: unknown }> = [];
  const updatedConversations: Array<Record<string, unknown>> = [];

  for (const targetUserId of uniqueTargetUserIds) {
    const conversation = await createOrGetConversation(senderId, { participantId: targetUserId });
    let lastCreatedMessage: Record<string, unknown> | null = null;

    for (const src of sourceMessages) {
      const clonedAttachments: IAttachment[] = (src.attachments ?? []).map((att) => ({
        url: att.url,
        publicId: att.publicId,
        type: att.type,
        name: att.name,
        mimeType: att.mimeType,
        size: att.size
      }));

      const { message, participantIds } = await createMessage(
        String(conversation.id),
        senderId,
        src.content ?? '',
        clonedAttachments,
        true
      );
      lastCreatedMessage = message as Record<string, unknown>;
      emittedEvents.push({ participantIds, message });
    }

    updatedConversations.push({
      ...conversation,
      lastMessage: lastCreatedMessage ?? conversation.lastMessage,
      updatedAt: new Date().toISOString()
    });
  }

  return {
    conversations: updatedConversations,
    forwardedCount: sourceMessages.length,
    emittedEvents
  };
};

export const markConversationRead = async (conversationId: string, userId: string) => {
  const conversation = await ensureConversationMember(conversationId, userId);

  const userObjectId = new Types.ObjectId(userId);
  const result = await MessageModel.updateMany(
    {
      conversationId: new Types.ObjectId(conversationId),
      sender: { $ne: userObjectId },
      readBy: { $ne: userObjectId },
      deletedFor: { $ne: userObjectId }
    },
    {
      $addToSet: { readBy: userObjectId }
    }
  );

  return {
    modifiedCount: result.modifiedCount ?? 0,
    participantIds: conversation.participants.map(String)
  };
};

export const deleteConversation = async (conversationId: string, userId: string) => {
  const conversation = await ensureConversationMember(conversationId, userId);
  const userObjectId = new Types.ObjectId(userId);
  const participantIds = conversation.participants.map(String);

  await MessageModel.updateMany(
    { conversationId: conversation._id },
    { $addToSet: { deletedFor: userObjectId } }
  );

  if (conversation.isGroup && participantIds.length > 1) {
    const updated = await ConversationModel.findByIdAndUpdate(
      conversation._id,
      { $pull: { participants: userObjectId } },
      { new: true }
    );
    const remaining = updated?.participants.length ?? 0;
    if (remaining === 0) {
      await MessageModel.deleteMany({ conversationId: conversation._id });
      await ConversationModel.findByIdAndDelete(conversation._id);
    }
    return {
      conversationId,
      participantIds: [userId]
    };
  }

  const updated = await ConversationModel.findByIdAndUpdate(
    conversation._id,
    { $addToSet: { deletedFor: userObjectId } },
    { new: true }
  );

  const deletedForSet = new Set((updated?.deletedFor ?? []).map(String));
  const allDeleted = participantIds.every((id) => deletedForSet.has(id));
  if (allDeleted) {
    await MessageModel.deleteMany({ conversationId: conversation._id });
    await ConversationModel.findByIdAndDelete(conversation._id);
  }

  return {
    conversationId,
    participantIds: [userId]
  };
};
