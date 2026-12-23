import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.middleware';
import { keyFetchRateLimiter, keyPublishRateLimiter } from '../../middleware/rate-limit.middleware';
import { validateBody } from '../../middleware/validate.middleware';
import * as keysController from './keys.controller';
import { publishKeysSchema, uploadOneTimePreKeysSchema } from './keys.validation';

const router = Router();

router.use(requireAuth);

router.post('/devices/allocate', keyPublishRateLimiter, keysController.allocateDeviceId);
router.get('/devices', keysController.getOwnDevices);
router.get('/devices/:userId', keysController.getUserDevices);
router.delete('/devices/:deviceId', keyPublishRateLimiter, keysController.revokeDevice);

router.get('/inventory/:deviceId', keysController.getPreKeyInventory);

router.post(
  '/publish',
  keyPublishRateLimiter,
  validateBody(publishKeysSchema),
  keysController.publishKeys
);

router.post(
  '/one-time-prekeys',
  keyPublishRateLimiter,
  validateBody(uploadOneTimePreKeysSchema),
  keysController.uploadOneTimePreKeys
);

router.get('/:userId/:deviceId', keyFetchRateLimiter, keysController.getPreKeyBundle);

export default router;
