import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.middleware';
import { validateBody } from '../../middleware/validate.middleware';
import * as userController from './user.controller';
import { updateProfileSchema } from './user.validation';

const router = Router();

router.use(requireAuth);

router.get('/', userController.getUsers);
router.put('/profile', validateBody(updateProfileSchema), userController.updateProfile);
router.delete('/profile', userController.deleteOwnAccount);
router.get('/:id', userController.getUserById);
router.delete('/:id', userController.deleteUser);

export default router;
