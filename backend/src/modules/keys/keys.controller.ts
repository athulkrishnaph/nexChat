import { Response } from 'express';
import { AuthenticatedRequest } from '../../middleware/auth.middleware';
import { IdentityNamespace } from '../../models/signed-prekey.model';
import { asyncHandler } from '../../utils/async-handler';
import { emitDeviceRevoked, emitUserDevicesUpdated } from '../chat/chat.socket';
import * as keysService from './keys.service';
import { PublishKeysInput, UploadOneTimePreKeysInput } from './keys.validation';

export const allocateDeviceId = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    const deviceId = await keysService.allocateNextDeviceId(req.userId!);
    res.status(200).json({ deviceId });
  }
);

export const publishKeys = asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const result = await keysService.publishDeviceKeys(
    req.userId!,
    req.body as PublishKeysInput
  );
  const devices = await keysService.getUserActiveDevices(req.userId!);
  emitUserDevicesUpdated(req.userId!, devices);
  res.status(200).json(result);
});

export const uploadOneTimePreKeys = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    const inventory = await keysService.uploadOneTimePreKeys(
      req.userId!,
      req.body as UploadOneTimePreKeysInput
    );
    res.status(200).json({ inventory });
  }
);

export const getOwnDevices = asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const devices = await keysService.getOwnDevices(req.userId!);
  res.status(200).json({ devices });
});

export const getUserDevices = asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const devices = await keysService.getUserActiveDevices(String(req.params.userId));
  res.status(200).json({ devices });
});

export const getPreKeyInventory = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    const deviceId = Number(req.params.deviceId);
    const identityType: IdentityNamespace =
      req.query.identityType === 'pni' ? 'pni' : 'aci';
    const inventory = await keysService.getPreKeyInventory(
      req.userId!,
      deviceId,
      identityType
    );
    res.status(200).json({ inventory });
  }
);

export const getPreKeyBundle = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    const userId = String(req.params.userId);
    const deviceId = Number(req.params.deviceId);
    const identityType: IdentityNamespace =
      req.query.identityType === 'pni' ? 'pni' : 'aci';

    const bundle = await keysService.fetchAndConsumePreKeyBundle(
      userId,
      deviceId,
      identityType
    );
    res.status(200).json({ bundle });
  }
);

export const revokeDevice = asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const deviceId = Number(req.params.deviceId);
  const device = await keysService.revokeOwnDevice(req.userId!, deviceId);
  emitDeviceRevoked(req.userId!, deviceId);
  res.status(200).json({ message: 'Device revoked successfully.', device });
});
