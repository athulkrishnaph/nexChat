import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.middleware';
import { validateBody } from '../../middleware/validate.middleware';
import * as chatController from './chat.controller';
import { createConversationSchema, editMessageSchema, sendMessageSchema } from './chat.validation';

const router = Router();

router.use(requireAuth);

router.get('/', chatController.getConversations);
router.post('/', validateBody(createConversationSchema), chatController.createOrGetConversation);
router.delete('/:id', chatController.deleteConversation);
router.get('/:id/messages', chatController.getMessages);
router.post('/:id/messages', validateBody(sendMessageSchema), chatController.sendMessage);
router.patch(
  '/:id/messages/:messageId',
  validateBody(editMessageSchema),
  chatController.editMessage
);
router.delete('/:id/messages/:messageId', chatController.deleteMessage);
router.patch('/:id/read', chatController.markAsRead);

export default router;
