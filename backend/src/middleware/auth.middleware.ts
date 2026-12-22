import { NextFunction, Request, Response } from 'express';
import { UserModel } from '../models/user.model';
import { ApiError } from '../utils/api-error';
import { asyncHandler } from '../utils/async-handler';
import { verifyAuthToken } from '../utils/jwt';

export interface AuthenticatedRequest extends Request {
  userId?: string;
}

/**
 * Verifies the Bearer JWT token and attaches `req.userId` for protected routes.
 */
export const requireAuth = asyncHandler(
  async (req: AuthenticatedRequest, _res: Response, next: NextFunction): Promise<void> => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new ApiError(401, 'Authentication token is required.');
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      throw new ApiError(401, 'Authentication token is required.');
    }

    let userId: string;
    try {
      const payload = verifyAuthToken(token);
      userId = payload.sub;
    } catch {
      throw new ApiError(401, 'Invalid or expired authentication token.');
    }

    const userExists = await UserModel.exists({ _id: userId });
    if (!userExists) {
      throw new ApiError(401, 'User account no longer exists.');
    }

    req.userId = userId;
    next();
  }
);
