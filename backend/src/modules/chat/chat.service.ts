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
    { path: 'participants', select: 'name email avatar bio status lastSeen' },
    {
      path: 'lastMessage',
      populate: { path: 'sender', select: 'name email avatar status' }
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
    participants: userObjectId
  })
    .sort({ updatedAt: -1 })
    .populate([
      { path: 'participants', select: 'name email avatar bio status lastSeen' },
      {
        path: 'lastMessage',
        populate: { path: 'sender', select: 'name email avatar status' }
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
  }

  await populateConversation(conversation);

  const userObjectId = new Types.ObjectId(currentUserId);
  const unreadCount = await MessageModel.countDocuments({
    conversationId: conversation._id,
    sender: { $ne: userObjectId },
    readBy: { $ne: userObjectId },
    deletedFor: { $ne: userObjectId },
    deletedForEveryone: { $ne: true }
  });

  return { ...conversation.toJSON(), unreadCount };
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
  attachments: IAttachment[] = []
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
    readBy: []
  });

  conversation.lastMessage = message._id as Types.ObjectId;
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

export const markConversationRead = async (conversationId: string, userId: string) => {
  await ensureConversationMember(conversationId, userId);

  const userObjectId = new Types.ObjectId(userId);
  await MessageModel.updateMany(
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
};

export const deleteConversation = async (conversationId: string, userId: string) => {
  const conversation = await ensureConversationMember(conversationId, userId);
  const participantIds = conversation.participants.map(String);

  if (conversation.isGroup && participantIds.length > 1) {
    const updated = await ConversationModel.findByIdAndUpdate(
      conversation._id,
      { $pull: { participants: new Types.ObjectId(userId) } },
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

  await MessageModel.deleteMany({ conversationId: conversation._id });
  await ConversationModel.findByIdAndDelete(conversation._id);

  return {
    conversationId,
    participantIds
  };
};
