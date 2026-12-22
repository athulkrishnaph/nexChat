import { Response } from 'express';
import { AuthenticatedRequest } from '../../middleware/auth.middleware';
import { ApiError } from '../../utils/api-error';
import { asyncHandler } from '../../utils/async-handler';
import { emitUserActivityStatus, emitUserDeleted, emitUserStatus } from '../chat/chat.socket';
import * as userService from './user.service';
import { UpdateProfileInput } from './user.validation';

export const getUsers = asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const search = typeof req.query.search === 'string' ? req.query.search : '';
  const users = await userService.listUsers(req.userId!, search);
  res.status(200).json({ users });
});

export const getUserById = asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const user = await userService.getUserById(String(req.params.id));
  res.status(200).json({ user });
});

export const updateProfile = asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const input = req.body as UpdateProfileInput;
  const user = await userService.updateProfile(req.userId!, input);
  if (input.status) {
    emitUserStatus(req.userId!, input.status);
  }
  if (input.showActivityStatus !== undefined) {
    emitUserActivityStatus(req.userId!, input.showActivityStatus);
  }
  res.status(200).json({ user });
});

export const uploadAvatar = asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  if (!req.file) {
    throw new ApiError(400, 'Please select an image file to upload.');
  }

  const user = await userService.uploadAvatar(req.userId!, req.file);
  res.status(200).json({ user });
});

export const deleteOwnAccount = asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const userId = req.userId!;
  await userService.deleteUser(userId);
  emitUserDeleted(userId);
  res.status(200).json({ message: 'Account deleted successfully.', userId });
});

export const deleteUser = asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const targetUserId = String(req.params.id);
  if (targetUserId !== req.userId!) {
    res.status(403).json({ message: 'You can only delete your own account.' });
    return;
  }

  await userService.deleteUser(targetUserId);
  emitUserDeleted(targetUserId);
  res.status(200).json({ message: 'Account deleted successfully.', userId: targetUserId });
});
