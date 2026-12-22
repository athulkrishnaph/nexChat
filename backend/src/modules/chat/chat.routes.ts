import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.middleware';
import { uploadChatMediaMiddleware } from '../../middleware/upload.middleware';
import { validateBody } from '../../middleware/validate.middleware';
import * as chatController from './chat.controller';
import {
  bulkDeleteMessagesSchema,
  createConversationSchema,
  editMessageSchema,
  forwardMessagesSchema,
  sendMessageSchema
} from './chat.validation';

const router = Router();

router.use(requireAuth);

router.get('/', chatController.getConversations);
router.post('/', validateBody(createConversationSchema), chatController.createOrGetConversation);
router.post('/forward', validateBody(forwardMessagesSchema), chatController.forwardMessages);
router.delete('/:id', chatController.deleteConversation);
router.get('/:id/messages', chatController.getMessages);
router.post('/:id/messages', validateBody(sendMessageSchema), chatController.sendMessage);
router.post(
  '/:id/messages/bulk-delete',
  validateBody(bulkDeleteMessagesSchema),
  chatController.bulkDeleteMessages
);
router.post(
  '/:id/attachments',
  uploadChatMediaMiddleware.array('files', 5),
  chatController.sendAttachments
);
router.patch(
  '/:id/messages/:messageId',
  validateBody(editMessageSchema),
  chatController.editMessage
);
router.delete('/:id/messages/:messageId', chatController.deleteMessage);
router.patch('/:id/read', chatController.markAsRead);

export default router;
