import { NextFunction, Request, Response } from 'express';
import { ZodSchema } from 'zod';
import { ApiError } from '../utils/api-error';

/**
 * Validates `req.body` against a Zod schema before passing control to the controller.
 */
export const validateBody =
  <T>(schema: ZodSchema<T>) =>
  (req: Request, _res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      const errors = result.error.issues.map((issue) => ({
        field: issue.path.join('.'),
        message: issue.message
      }));
      throw new ApiError(400, errors[0]?.message ?? 'Validation failed.', errors);
    }
    req.body = result.data;
    next();
  };
