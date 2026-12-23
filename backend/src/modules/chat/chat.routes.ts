import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.middleware';
import { messageRateLimiter } from '../../middleware/rate-limit.middleware';
import { uploadEncryptedBlobMiddleware } from '../../middleware/upload.middleware';
import { validateBody } from '../../middleware/validate.middleware';
import * as chatController from './chat.controller';
import {
  bulkDeleteMessagesSchema,
  createConversationSchema,
  editEncryptedMessageSchema,
  sendEncryptedMessageSchema
} from './chat.validation';

const router = Router();

router.use(requireAuth);

router.get('/', chatController.getConversations);
router.post('/', validateBody(createConversationSchema), chatController.createOrGetConversation);
router.delete('/:id', chatController.deleteConversation);
router.get('/:id/messages', chatController.getMessages);
router.post(
  '/:id/messages',
  messageRateLimiter,
  validateBody(sendEncryptedMessageSchema),
  chatController.sendMessage
);
router.post(
  '/:id/messages/bulk-delete',
  validateBody(bulkDeleteMessagesSchema),
  chatController.bulkDeleteMessages
);
router.post(
  '/:id/encrypted-attachments',
  messageRateLimiter,
  uploadEncryptedBlobMiddleware.single('file'),
  chatController.uploadEncryptedAttachment
);
router.patch(
  '/:id/messages/:messageId',
  messageRateLimiter,
  validateBody(editEncryptedMessageSchema),
  chatController.editMessage
);
router.delete('/:id/messages/:messageId', chatController.deleteMessage);
router.patch('/:id/read', chatController.markAsRead);

export default router;
