import { NextFunction, Request, RequestHandler, Response } from 'express';

/**
 * Wraps async Express route handlers and forwards rejected promises to error middleware.
 */
export const asyncHandler =
  (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
