import { Response } from 'express';
import { AuthenticatedRequest } from '../../middleware/auth.middleware';
import { asyncHandler } from '../../utils/async-handler';
import * as authService from './auth.service';
import { LoginInput, RegisterInput } from './auth.validation';

export const register = asyncHandler(async (req, res: Response) => {
  const result = await authService.registerUser(req.body as RegisterInput);
  res.status(201).json(result);
});

export const login = asyncHandler(async (req, res: Response) => {
  const result = await authService.loginUser(req.body as LoginInput);
  res.status(200).json(result);
});

export const getMe = asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const user = await authService.getCurrentUser(req.userId!);
  res.status(200).json({ user });
});

export const logout = asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  await authService.logoutUser(req.userId!);
  res.status(200).json({ message: 'Logged out successfully.' });
});
