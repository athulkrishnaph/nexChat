import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.middleware';
import { uploadAvatarMiddleware } from '../../middleware/upload.middleware';
import { validateBody } from '../../middleware/validate.middleware';
import * as userController from './user.controller';
import { updateProfileSchema } from './user.validation';

const router = Router();

router.use(requireAuth);

router.get('/', userController.getUsers);
router.put('/profile', validateBody(updateProfileSchema), userController.updateProfile);
router.post(
  '/profile/avatar',
  uploadAvatarMiddleware.single('avatar'),
  userController.uploadAvatar
);
router.delete('/profile', userController.deleteOwnAccount);
router.get('/:id', userController.getUserById);
router.delete('/:id', userController.deleteUser);

export default router;
