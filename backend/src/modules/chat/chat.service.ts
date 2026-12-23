import { Types } from 'mongoose';
import { uploadBufferToCloudinary } from '../../config/cloudinary';
import { ConversationModel, IConversation } from '../../models/conversation.model';
import { DeviceModel } from '../../models/device.model';
import { IMessage, MessageModel } from '../../models/message.model';
import { UserModel } from '../../models/user.model';
import { ApiError } from '../../utils/api-error';
import { ensureActiveOwnDevice } from '../keys/keys.service';
import {
  AddGroupMembersInput,
  CreateConversationInput,
  EditEncryptedMessageInput,
  SendEncryptedMessageInput,
  UpdateGroupAdminInput,
  UpdateGroupInput
} from './chat.validation';

export type DeleteMessageScope = 'me' | 'everyone';

const populateConversation = async (conversation: IConversation) => {
  await conversation.populate([
    { path: 'participants', select: 'name email avatar bio status showActivityStatus lastSeen' },
    {
      path: 'lastMessage',
      populate: { path: 'senderId', select: 'name email avatar status showActivityStatus' }
    }
  ]);
  return conversation;
};

export const ensureConversationMember = async (conversationId: string, userId: string) => {
  if (!Types.ObjectId.isValid(conversationId)) {
    throw new ApiError(400, 'Invalid conversation ID.');
  }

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

const pickDeviceRepresentativeMessages = (
  docs: IMessage[],
  userId: string,
  deviceId?: number
): Record<string, unknown>[] => {
  const byClientId = new Map<string, IMessage[]>();
  const orderedKeys: string[] = [];

  for (const doc of docs) {
    const key = doc.clientMessageId || doc.id;
    if (!byClientId.has(key)) {
      byClientId.set(key, []);
      orderedKeys.push(key);
    }
    byClientId.get(key)!.push(doc);
  }

  const result: Record<string, unknown>[] = [];
  for (const key of orderedKeys) {
    const group = byClientId.get(key)!;
    // Prefer envelope addressed specifically to this (userId, deviceId)
    let chosen =
      deviceId !== undefined
        ? group.find(
            (m) => String(m.recipientId) === userId && m.recipientDeviceId === deviceId
          )
        : undefined;

    if (!chosen && deviceId !== undefined) {
      chosen = group.find(
        (m) =>
          String(m.senderId instanceof Types.ObjectId ? m.senderId : (m.senderId as { _id?: unknown })?._id ?? m.senderId) ===
            userId && m.senderDeviceId === deviceId
      );
    }

    if (!chosen) {
      chosen =
        group.find((m) => String(m.recipientId) === userId) ??
        group[0];
    }

    result.push(chosen.toJSON() as Record<string, unknown>);
  }

  return result;
};

const getLatestVisibleMessage = async (
  conversationId: Types.ObjectId,
  userObjectId: Types.ObjectId,
  userId: string,
  deviceId?: number
) => {
  const recent = await MessageModel.find({
    conversationId,
    deletedFor: { $ne: userObjectId }
  })
    .sort({ createdAt: -1 })
    .limit(20)
    .populate('senderId', 'name email avatar status');

  if (recent.length === 0) {
    return null;
  }

  const latestClientId = recent[0].clientMessageId || recent[0].id;
  const latestGroup = recent.filter((m) => (m.clientMessageId || m.id) === latestClientId);
  return pickDeviceRepresentativeMessages(latestGroup, userId, deviceId)[0] ?? null;
};

export const getUserConversations = async (userId: string, deviceId?: number) => {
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
        populate: { path: 'senderId', select: 'name email avatar status showActivityStatus' }
      }
    ]);

  const convIds = conversations.map((c) => c._id);

  // Count distinct logical messages (by clientMessageId) unread by userId
  const unreadAgg = await MessageModel.aggregate<{ _id: Types.ObjectId; count: number }>([
    {
      $match: {
        conversationId: { $in: convIds },
        senderId: { $ne: userObjectId },
        readBy: { $ne: userObjectId },
        deletedFor: { $ne: userObjectId },
        deletedForEveryone: { $ne: true }
      }
    },
    {
      $group: {
        _id: { conversationId: '$conversationId', clientMessageId: '$clientMessageId' }
      }
    },
    {
      $group: {
        _id: '$_id.conversationId',
        count: { $sum: 1 }
      }
    }
  ]);

  const unreadMap = new Map(unreadAgg.map((row) => [String(row._id), row.count]));

  return Promise.all(
    conversations.map(async (conv) => {
      const json = conv.toJSON() as Record<string, unknown>;
      json.lastMessage = await getLatestVisibleMessage(
        conv._id as Types.ObjectId,
        userObjectId,
        userId,
        deviceId
      );

      return {
        ...json,
        unreadCount: unreadMap.get(conv.id) ?? 0
      };
    })
  );
};

export const createOrGetConversation = async (
  currentUserId: string,
  input: CreateConversationInput,
  deviceId?: number
) => {
  if (input.isGroup && input.participantIds?.length) {
    const otherIds = input.participantIds.filter(
      (id) => id !== currentUserId && Types.ObjectId.isValid(id)
    );
    const uniqueIds = Array.from(new Set([currentUserId, ...otherIds]));

    if (uniqueIds.length < 2) {
      throw new ApiError(400, 'Select at least one other valid user to create a group.');
    }

    const existingCount = await UserModel.countDocuments({
      _id: { $in: uniqueIds }
    });
    if (existingCount !== uniqueIds.length) {
      throw new ApiError(404, 'One or more selected participants do not exist.');
    }

    const creatorObjectId = new Types.ObjectId(currentUserId);
    const conversation = await ConversationModel.create({
      participants: uniqueIds,
      isGroup: true,
      name: input.name?.trim() || 'Group Chat',
      description: input.description?.trim() ?? '',
      icon: input.icon?.trim() || undefined,
      createdBy: creatorObjectId,
      admins: [creatorObjectId]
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
  const convJson = conversation.toJSON() as Record<string, unknown>;
  convJson.lastMessage = await getLatestVisibleMessage(
    conversation._id as Types.ObjectId,
    userObjectId,
    currentUserId,
    deviceId
  );

  const unreadLogical = await MessageModel.distinct('clientMessageId', {
    conversationId: conversation._id,
    senderId: { $ne: userObjectId },
    readBy: { $ne: userObjectId },
    deletedFor: { $ne: userObjectId },
    deletedForEveryone: { $ne: true }
  });

  return { ...convJson, id: conversation.id, unreadCount: unreadLogical.length };
};

export const getMessages = async (
  conversationId: string,
  userId: string,
  deviceId?: number
) => {
  await ensureConversationMember(conversationId, userId);

  const userObjectId = new Types.ObjectId(userId);
  const messages = await MessageModel.find({
    conversationId: new Types.ObjectId(conversationId),
    deletedFor: { $ne: userObjectId }
  })
    .sort({ createdAt: 1 })
    .populate('senderId', 'name email avatar status');

  return pickDeviceRepresentativeMessages(messages, userId, deviceId);
};

export const createEncryptedMessage = async (
  conversationId: string,
  senderId: string,
  input: SendEncryptedMessageInput
) => {
  const conversation = await ensureConversationMember(conversationId, senderId);
  await ensureActiveOwnDevice(senderId, input.senderDeviceId);

  await DeviceModel.updateOne(
    { userId: new Types.ObjectId(senderId), deviceId: input.senderDeviceId },
    { $set: { lastSeenAt: new Date() } }
  );

  const participantSet = new Set(conversation.participants.map(String));

  // Verify every recipient belongs to the conversation and each target device is active
  const targetDeviceChecks = await Promise.all(
    input.envelopes.map(async (env) => {
      if (!participantSet.has(env.recipientId)) {
        throw new ApiError(
          403,
          `Recipient ${env.recipientId} is not a member of this conversation.`
        );
      }

      const targetDevice = await DeviceModel.findOne({
        userId: new Types.ObjectId(env.recipientId),
        deviceId: env.recipientDeviceId,
        status: 'active'
      }).select('_id');

      if (!targetDevice) {
        throw new ApiError(
          409,
          `Target device ${env.recipientDeviceId} for recipient ${env.recipientId} is not active.`,
          [
            {
              field: 'recipientDeviceId',
              message: `STALE_DEVICE:${env.recipientId}:${env.recipientDeviceId}`
            }
          ]
        );
      }

      return env;
    })
  );

  // Deduplicate if client accidentally repeated a recipientDevice
  const uniqueEnvelopes = new Map<string, (typeof targetDeviceChecks)[number]>();
  for (const env of targetDeviceChecks) {
    uniqueEnvelopes.set(`${env.recipientId}:${env.recipientDeviceId}`, env);
  }

  const createdDocs = await MessageModel.insertMany(
    Array.from(uniqueEnvelopes.values()).map((env) => ({
      conversationId: conversation._id,
      clientMessageId: input.clientMessageId,
      senderId: new Types.ObjectId(senderId),
      recipientId: new Types.ObjectId(env.recipientId),
      senderDeviceId: input.senderDeviceId,
      recipientDeviceId: env.recipientDeviceId,
      ciphertext: env.ciphertext,
      protocolHeader: env.protocolHeader ?? {
        protocol: 'signal-pqxdh-triple-ratchet',
        version: 1
      },
      messageType: env.messageType,
      forwarded: Boolean(input.forwarded),
      readBy: []
    }))
  );

  const populatedDocs = await MessageModel.find({
    _id: { $in: createdDocs.map((d) => d._id) }
  }).populate('senderId', 'name email avatar status');

  conversation.lastMessage = populatedDocs[0]._id as Types.ObjectId;
  conversation.deletedFor = [];
  await conversation.save();

  const deliveries = populatedDocs.map((doc) => ({
    recipientId: String(doc.recipientId),
    recipientDeviceId: doc.recipientDeviceId,
    message: doc.toJSON() as Record<string, unknown>
  }));

  const senderAnchor =
    populatedDocs.find(
      (d) =>
        String(d.recipientId) === senderId && d.recipientDeviceId === input.senderDeviceId
    ) ?? populatedDocs[0];

  return {
    message: senderAnchor.toJSON(),
    deliveries,
    participantIds: conversation.participants.map(String)
  };
};

export const uploadEncryptedAttachmentBlob = async (
  conversationId: string,
  senderId: string,
  file: Express.Multer.File
) => {
  await ensureConversationMember(conversationId, senderId);

  const randomSuffix = Math.random().toString(36).slice(2, 10);
  const uploaded = await uploadBufferToCloudinary(file.buffer, {
    folder: `nexchat/e2ee/${conversationId}`,
    resourceType: 'raw',
    fileName: `enc_${Date.now()}_${randomSuffix}`
  });

  return {
    url: uploaded.url,
    publicId: uploaded.publicId,
    size: uploaded.bytes || file.size
  };
};

export const editEncryptedMessage = async (
  conversationId: string,
  messageId: string,
  userId: string,
  input: EditEncryptedMessageInput
) => {
  const conversation = await ensureConversationMember(conversationId, userId);
  await ensureActiveOwnDevice(userId, input.senderDeviceId);

  const targetMsg = await MessageModel.findOne({
    _id: messageId,
    conversationId: conversation._id
  });

  if (!targetMsg) {
    throw new ApiError(404, 'Message not found.');
  }

  if (String(targetMsg.senderId) !== userId) {
    throw new ApiError(403, 'You can only edit your own messages.');
  }

  if (targetMsg.deletedForEveryone) {
    throw new ApiError(400, 'Deleted messages cannot be edited.');
  }

  const now = new Date();
  const clientMessageId = targetMsg.clientMessageId;

  await Promise.all(
    input.envelopes.map((env) =>
      MessageModel.updateOne(
        {
          conversationId: conversation._id,
          clientMessageId,
          senderId: new Types.ObjectId(userId),
          recipientId: new Types.ObjectId(env.recipientId),
          recipientDeviceId: env.recipientDeviceId
        },
        {
          $set: {
            senderDeviceId: input.senderDeviceId,
            ciphertext: env.ciphertext,
            protocolHeader: env.protocolHeader ?? {
              protocol: 'signal-pqxdh-triple-ratchet',
              version: 1
            },
            messageType: env.messageType,
            edited: true,
            editedAt: now
          }
        }
      )
    )
  );

  const updatedDocs = await MessageModel.find({
    conversationId: conversation._id,
    clientMessageId
  }).populate('senderId', 'name email avatar status');

  const deliveries = updatedDocs.map((doc) => ({
    recipientId: String(doc.recipientId),
    recipientDeviceId: doc.recipientDeviceId,
    message: doc.toJSON() as Record<string, unknown>
  }));

  const senderAnchor =
    updatedDocs.find((d) => String(d._id) === messageId) ?? updatedDocs[0];

  return {
    message: senderAnchor.toJSON(),
    deliveries,
    participantIds: conversation.participants.map(String)
  };
};

export const deleteMessage = async (
  conversationId: string,
  messageId: string,
  userId: string,
  scope: DeleteMessageScope,
  deviceId?: number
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

  const clientMessageId = message.clientMessageId;

  if (scope === 'everyone') {
    if (String(message.senderId) !== userId) {
      throw new ApiError(403, 'You can only delete your own messages for everyone.');
    }

    await MessageModel.updateMany(
      { conversationId: conversation._id, clientMessageId },
      {
        $set: {
          deletedForEveryone: true,
          deletedAt: new Date(),
          ciphertext: '',
          messageType: 'deleted',
          edited: false,
          forwarded: false
        }
      }
    );

    const updated = await MessageModel.findById(message._id).populate(
      'senderId',
      'name email avatar status'
    );

    return {
      scope: 'everyone' as const,
      conversationId,
      messageId,
      clientMessageId,
      message: updated!.toJSON(),
      participantIds: conversation.participants.map(String)
    };
  }

  await MessageModel.updateMany(
    { conversationId: conversation._id, clientMessageId },
    { $addToSet: { deletedFor: userObjectId } }
  );

  const lastMessage = await getLatestVisibleMessage(
    conversation._id as Types.ObjectId,
    userObjectId,
    userId,
    deviceId
  );

  return {
    scope: 'me' as const,
    conversationId,
    messageId,
    clientMessageId,
    lastMessage
  };
};

export const bulkDeleteMessages = async (
  conversationId: string,
  messageIds: string[],
  userId: string,
  scope: DeleteMessageScope,
  deviceId?: number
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

  const clientMessageIds = Array.from(new Set(messages.map((m) => m.clientMessageId)));

  if (scope === 'everyone') {
    const hasUnauthorized = messages.some((msg) => String(msg.senderId) !== userId);
    if (hasUnauthorized) {
      throw new ApiError(403, 'You can only delete your own messages for everyone.');
    }

    const now = new Date();
    await MessageModel.updateMany(
      { conversationId: conversation._id, clientMessageId: { $in: clientMessageIds } },
      {
        $set: {
          deletedForEveryone: true,
          deletedAt: now,
          ciphertext: '',
          messageType: 'deleted',
          edited: false,
          forwarded: false
        }
      }
    );

    const updatedMessages = await MessageModel.find({
      _id: { $in: messages.map((m) => m._id) }
    }).populate('senderId', 'name email avatar status');

    return {
      scope: 'everyone' as const,
      conversationId,
      messageIds: updatedMessages.map((m) => m.id),
      messages: updatedMessages.map((m) => m.toJSON()),
      participantIds: conversation.participants.map(String)
    };
  }

  await MessageModel.updateMany(
    { conversationId: conversation._id, clientMessageId: { $in: clientMessageIds } },
    { $addToSet: { deletedFor: userObjectId } }
  );

  const lastMessage = await getLatestVisibleMessage(
    conversation._id as Types.ObjectId,
    userObjectId,
    userId,
    deviceId
  );

  return {
    scope: 'me' as const,
    conversationId,
    messageIds: messages.map((m) => m.id),
    lastMessage
  };
};

export const markConversationRead = async (conversationId: string, userId: string) => {
  const conversation = await ensureConversationMember(conversationId, userId);

  const userObjectId = new Types.ObjectId(userId);
  const result = await MessageModel.updateMany(
    {
      conversationId: new Types.ObjectId(conversationId),
      senderId: { $ne: userObjectId },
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

const ensureGroupConversation = async (conversationId: string, userId: string) => {
  const conversation = await ensureConversationMember(conversationId, userId);
  if (!conversation.isGroup) {
    throw new ApiError(400, 'This action is only supported for group conversations.');
  }
  return conversation;
};

const isGroupCreator = (conversation: IConversation, userId: string): boolean =>
  Boolean(conversation.createdBy && String(conversation.createdBy) === userId);

const isGroupAdmin = (conversation: IConversation, userId: string): boolean =>
  isGroupCreator(conversation, userId) ||
  (conversation.admins ?? []).some((id) => String(id) === userId);

export const updateGroupInfo = async (
  conversationId: string,
  userId: string,
  input: UpdateGroupInput
) => {
  const conversation = await ensureGroupConversation(conversationId, userId);
  if (!isGroupAdmin(conversation, userId)) {
    throw new ApiError(403, 'Only group admins or the group creator can update group details.');
  }

  if (input.name !== undefined) {
    conversation.name = input.name.trim();
  }
  if (input.description !== undefined) {
    conversation.description = input.description.trim();
  }
  if (input.icon !== undefined) {
    conversation.icon = input.icon.trim() || undefined;
  }

  await conversation.save();
  await populateConversation(conversation);

  return {
    conversation: conversation.toJSON(),
    participantIds: conversation.participants.map(String)
  };
};

export const uploadGroupIcon = async (
  conversationId: string,
  userId: string,
  file: Express.Multer.File
) => {
  const conversation = await ensureGroupConversation(conversationId, userId);
  if (!isGroupAdmin(conversation, userId)) {
    throw new ApiError(403, 'Only group admins or the group creator can update the group icon.');
  }

  const uploaded = await uploadBufferToCloudinary(file.buffer, {
    folder: `nexchat/groups/${conversationId}`,
    resourceType: 'image',
    transformation: [{ width: 400, height: 400, crop: 'fill' }]
  });

  conversation.icon = uploaded.url;
  await conversation.save();
  await populateConversation(conversation);

  return {
    conversation: conversation.toJSON(),
    participantIds: conversation.participants.map(String)
  };
};

export const addGroupMembers = async (
  conversationId: string,
  userId: string,
  input: AddGroupMembersInput
) => {
  const conversation = await ensureGroupConversation(conversationId, userId);
  if (!isGroupAdmin(conversation, userId)) {
    throw new ApiError(403, 'Only group admins or the group creator can add members.');
  }

  const validIds = Array.from(
    new Set(input.memberIds.filter((id) => Types.ObjectId.isValid(id)))
  );
  if (validIds.length === 0) {
    throw new ApiError(400, 'Please select at least one valid user.');
  }

  const existingUsersCount = await UserModel.countDocuments({
    _id: { $in: validIds }
  });
  if (existingUsersCount !== validIds.length) {
    throw new ApiError(404, 'One or more selected users do not exist.');
  }

  const memberObjectIds = validIds.map((id) => new Types.ObjectId(id));
  const updated = await ConversationModel.findByIdAndUpdate(
    conversation._id,
    {
      $addToSet: { participants: { $each: memberObjectIds } },
      $pull: { deletedFor: { $in: memberObjectIds } }
    },
    { new: true }
  );

  if (!updated) {
    throw new ApiError(404, 'Conversation not found.');
  }

  await populateConversation(updated);

  return {
    conversation: updated.toJSON(),
    participantIds: updated.participants.map(String)
  };
};

export const removeGroupMember = async (
  conversationId: string,
  userId: string,
  targetMemberId: string
) => {
  const conversation = await ensureGroupConversation(conversationId, userId);
  if (!isGroupAdmin(conversation, userId)) {
    throw new ApiError(403, 'Only group admins or the group creator can remove members.');
  }

  if (!Types.ObjectId.isValid(targetMemberId)) {
    throw new ApiError(400, 'Invalid member ID.');
  }

  if (targetMemberId === userId) {
    throw new ApiError(400, 'Use Leave Group to remove yourself from the group.');
  }

  if (isGroupCreator(conversation, targetMemberId)) {
    throw new ApiError(403, 'The group creator cannot be removed from the group.');
  }

  const isTargetParticipant = conversation.participants.some(
    (id) => String(id) === targetMemberId
  );
  if (!isTargetParticipant) {
    throw new ApiError(404, 'User is not a member of this group.');
  }

  if (isGroupAdmin(conversation, targetMemberId) && !isGroupCreator(conversation, userId)) {
    throw new ApiError(403, 'Only the group creator can remove another admin.');
  }

  const targetObjectId = new Types.ObjectId(targetMemberId);
  const updated = await ConversationModel.findByIdAndUpdate(
    conversation._id,
    {
      $pull: {
        participants: targetObjectId,
        admins: targetObjectId
      }
    },
    { new: true }
  );

  if (!updated) {
    throw new ApiError(404, 'Conversation not found.');
  }

  await populateConversation(updated);

  return {
    conversation: updated.toJSON(),
    participantIds: updated.participants.map(String),
    removedUserId: targetMemberId
  };
};

export const updateGroupAdmin = async (
  conversationId: string,
  userId: string,
  targetMemberId: string,
  input: UpdateGroupAdminInput
) => {
  const conversation = await ensureGroupConversation(conversationId, userId);
  if (!isGroupCreator(conversation, userId)) {
    throw new ApiError(
      403,
      'Only the group creator can promote or demote group admins.'
    );
  }

  if (!Types.ObjectId.isValid(targetMemberId)) {
    throw new ApiError(400, 'Invalid member ID.');
  }

  if (isGroupCreator(conversation, targetMemberId) && !input.isAdmin) {
    throw new ApiError(400, 'The group creator remains an admin.');
  }

  const isTargetParticipant = conversation.participants.some(
    (id) => String(id) === targetMemberId
  );
  if (!isTargetParticipant) {
    throw new ApiError(404, 'User is not a member of this group.');
  }

  const targetObjectId = new Types.ObjectId(targetMemberId);
  const updated = await ConversationModel.findByIdAndUpdate(
    conversation._id,
    input.isAdmin
      ? { $addToSet: { admins: targetObjectId } }
      : { $pull: { admins: targetObjectId } },
    { new: true }
  );

  if (!updated) {
    throw new ApiError(404, 'Conversation not found.');
  }

  await populateConversation(updated);

  return {
    conversation: updated.toJSON(),
    participantIds: updated.participants.map(String)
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
      {
        $pull: {
          participants: userObjectId,
          admins: userObjectId
        }
      },
      { new: true }
    );
    const remaining = updated?.participants.length ?? 0;
    if (remaining === 0) {
      await MessageModel.deleteMany({ conversationId: conversation._id });
      await ConversationModel.findByIdAndDelete(conversation._id);
      return {
        conversationId,
        participantIds: [userId],
        remainingParticipantIds: [] as string[],
        updatedGroup: null
      };
    }

    if (updated && updated.createdBy && String(updated.createdBy) === userId) {
      const nextOwner = updated.admins[0] ?? updated.participants[0];
      updated.createdBy = nextOwner;
      if (!updated.admins.some((id) => String(id) === String(nextOwner))) {
        updated.admins.push(nextOwner);
      }
      await updated.save();
    }

    if (updated) {
      await populateConversation(updated);
    }

    return {
      conversationId,
      participantIds: [userId],
      remainingParticipantIds: updated ? updated.participants.map(String) : [],
      updatedGroup: updated ? updated.toJSON() : null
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
    participantIds: [userId],
    remainingParticipantIds: [] as string[],
    updatedGroup: null
  };
};
