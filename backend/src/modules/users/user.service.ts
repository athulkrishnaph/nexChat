import { FilterQuery, Types } from 'mongoose';
import { uploadBufferToCloudinary } from '../../config/cloudinary';
import { ConversationModel } from '../../models/conversation.model';
import { DeviceModel } from '../../models/device.model';
import { MessageModel } from '../../models/message.model';
import { OneTimePreKeyModel } from '../../models/one-time-prekey.model';
import { SignedPreKeyModel } from '../../models/signed-prekey.model';
import { IUser, UserModel } from '../../models/user.model';
import { ApiError } from '../../utils/api-error';
import { UpdateProfileInput } from './user.validation';

export const listUsers = async (currentUserId: string, search?: string) => {
  const filter: FilterQuery<IUser> = {
    _id: { $ne: currentUserId }
  };

  if (search && search.trim()) {
    const escaped = search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escaped, 'i');
    filter.$or = [{ name: regex }, { email: regex }];
  }

  const users = await UserModel.find(filter).sort({ status: -1, name: 1 });
  return users.map((user) => user.toJSON());
};

export const getUserById = async (userId: string) => {
  const user = await UserModel.findById(userId);
  if (!user) {
    throw new ApiError(404, 'User not found.');
  }
  return user.toJSON();
};

export const updateProfile = async (userId: string, input: UpdateProfileInput) => {
  const updateFields: Record<string, unknown> = {
    name: input.name
  };

  if (input.bio !== undefined) {
    updateFields.bio = input.bio;
  }
  if (input.avatar !== undefined) {
    updateFields.avatar = input.avatar || undefined;
  }
  if (input.showActivityStatus !== undefined) {
    updateFields.showActivityStatus = input.showActivityStatus;
  }
  if (input.status !== undefined) {
    updateFields.status = input.status;
  }

  const user = await UserModel.findByIdAndUpdate(
    userId,
    { $set: updateFields },
    { new: true, runValidators: true }
  );

  if (!user) {
    throw new ApiError(404, 'User not found.');
  }

  return user.toJSON();
};

export const uploadAvatar = async (userId: string, file: Express.Multer.File) => {
  const uploaded = await uploadBufferToCloudinary(file.buffer, {
    folder: 'nexchat/avatars',
    resourceType: 'image',
    transformation: [{ width: 400, height: 400, crop: 'fill', gravity: 'face' }]
  });

  const user = await UserModel.findByIdAndUpdate(
    userId,
    { $set: { avatar: uploaded.url } },
    { new: true, runValidators: true }
  );

  if (!user) {
    throw new ApiError(404, 'User not found.');
  }

  return user.toJSON();
};

export const deleteUser = async (targetUserId: string): Promise<void> => {
  const user = await UserModel.findById(targetUserId);
  if (!user) {
    throw new ApiError(404, 'User not found.');
  }

  const userObjectId = new Types.ObjectId(targetUserId);

  // Remove 1-to-1 conversations involving this user and all their messages
  const directConversations = await ConversationModel.find({
    isGroup: false,
    participants: userObjectId
  }).select('_id');

  const directConvIds = directConversations.map((c) => c._id);
  if (directConvIds.length > 0) {
    await MessageModel.deleteMany({ conversationId: { $in: directConvIds } });
    await ConversationModel.deleteMany({ _id: { $in: directConvIds } });
  }

  // Pull user from any group conversations
  await ConversationModel.updateMany(
    { isGroup: true, participants: userObjectId },
    { $pull: { participants: userObjectId } }
  );

  // Purge user's registered E2EE devices and public key bundles
  await Promise.all([
    DeviceModel.deleteMany({ userId: userObjectId }),
    SignedPreKeyModel.deleteMany({ userId: userObjectId }),
    OneTimePreKeyModel.deleteMany({ userId: userObjectId })
  ]);

  await UserModel.findByIdAndDelete(userObjectId);
};
