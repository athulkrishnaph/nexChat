import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.middleware';
import { messageRateLimiter } from '../../middleware/rate-limit.middleware';
import { validateBody } from '../../middleware/validate.middleware';
import * as chatController from './chat.controller';
import { sendEncryptedMessageSchema } from './chat.validation';

const router = Router();

router.use(requireAuth);

router.post(
  '/send',
  messageRateLimiter,
  validateBody(sendEncryptedMessageSchema),
  chatController.sendMessage
);
router.get('/:conversationId', chatController.getMessages);

export default router;
