import rateLimit from 'express-rate-limit';

export const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { message: 'Too many authentication attempts. Please try again shortly.' }
});

export const keyFetchRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { message: 'Too many prekey bundle requests. Please slow down.' }
});

export const keyPublishRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { message: 'Too many key publish requests. Please slow down.' }
});

export const messageRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 180,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { message: 'Message rate limit exceeded. Please pause briefly.' }
});
