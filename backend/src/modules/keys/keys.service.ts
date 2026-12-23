import { Types } from 'mongoose';
import { DeviceModel } from '../../models/device.model';
import { OneTimePreKeyModel } from '../../models/one-time-prekey.model';
import { IdentityNamespace, SignedPreKeyModel } from '../../models/signed-prekey.model';
import { UserModel } from '../../models/user.model';
import { ApiError } from '../../utils/api-error';
import { PublishKeysInput, UploadOneTimePreKeysInput } from './keys.validation';

const MAX_ACTIVE_DEVICES_PER_USER = 10;
const MAX_ONE_TIME_PREKEYS_PER_TYPE = 100;
const DEFAULT_SIGNED_PREKEY_TTL_MS = 14 * 24 * 60 * 60 * 1000;

export const ensureActiveOwnDevice = async (userId: string, deviceId: number) => {
  const device = await DeviceModel.findOne({
    userId: new Types.ObjectId(userId),
    deviceId
  });

  if (!device) {
    throw new ApiError(403, `Device ${deviceId} is not registered for this account.`);
  }

  if (device.status === 'revoked') {
    throw new ApiError(403, 'This device has been revoked. Please re-register or clear local keys.');
  }

  return device;
};

export const allocateNextDeviceId = async (userId: string): Promise<number> => {
  const userObjectId = new Types.ObjectId(userId);
  const existingDevices = await DeviceModel.find({ userId: userObjectId })
    .select('deviceId status')
    .sort({ deviceId: 1 });

  const activeCount = existingDevices.filter((d) => d.status === 'active').length;
  if (activeCount >= MAX_ACTIVE_DEVICES_PER_USER) {
    throw new ApiError(
      400,
      `Maximum of ${MAX_ACTIVE_DEVICES_PER_USER} active devices reached. Please revoke an old device first.`
    );
  }

  const usedIds = new Set(existingDevices.map((d) => d.deviceId));
  let candidate = 1;
  while (usedIds.has(candidate)) {
    candidate += 1;
  }
  return candidate;
};

export const publishDeviceKeys = async (userId: string, input: PublishKeysInput) => {
  const userObjectId = new Types.ObjectId(userId);
  const identityType: IdentityNamespace = input.identityType ?? 'aci';
  const assignedDeviceId = input.deviceId ?? (await allocateNextDeviceId(userId));

  const existingDevice = await DeviceModel.findOne({
    userId: userObjectId,
    deviceId: assignedDeviceId
  });

  if (existingDevice && existingDevice.status === 'revoked') {
    throw new ApiError(403, 'This device was revoked and cannot publish keys.');
  }

  if (!existingDevice) {
    const activeCount = await DeviceModel.countDocuments({
      userId: userObjectId,
      status: 'active'
    });
    if (activeCount >= MAX_ACTIVE_DEVICES_PER_USER) {
      throw new ApiError(
        400,
        `Maximum of ${MAX_ACTIVE_DEVICES_PER_USER} active devices reached. Please revoke an old device first.`
      );
    }
  }

  const device = await DeviceModel.findOneAndUpdate(
    { userId: userObjectId, deviceId: assignedDeviceId },
    {
      $set: {
        deviceName: input.deviceName ?? existingDevice?.deviceName ?? 'Web Browser',
        deviceType: input.deviceType ?? existingDevice?.deviceType ?? 'web',
        registrationId: input.registrationId,
        identityKey: input.identityKey,
        identityCommitment: input.identityCommitment,
        status: 'active',
        lastSeenAt: new Date()
      }
    },
    { upsert: true, new: true, runValidators: true }
  );

  const expiresAt = input.ecSignedPreKey.expiresAt
    ? new Date(input.ecSignedPreKey.expiresAt)
    : new Date(Date.now() + DEFAULT_SIGNED_PREKEY_TTL_MS);

  await SignedPreKeyModel.findOneAndUpdate(
    { userId: userObjectId, deviceId: assignedDeviceId, identityType },
    {
      $set: {
        keyId: input.ecSignedPreKey.keyId,
        publicKey: input.ecSignedPreKey.publicKey,
        signature: input.ecSignedPreKey.signature,
        kyberPreKeyId: input.kemLastResortPreKey?.keyId,
        kyberPublicKey: input.kemLastResortPreKey?.publicKey,
        kyberSignature: input.kemLastResortPreKey?.signature,
        expiresAt
      }
    },
    { upsert: true, new: true, runValidators: true }
  );

  if (input.oneTimePreKeys?.length) {
    await insertOneTimePreKeyBatch(
      userObjectId,
      assignedDeviceId,
      identityType,
      input.oneTimePreKeys
    );
  }

  const inventory = await getPreKeyInventory(userId, assignedDeviceId, identityType);

  return {
    device: device.toJSON(),
    inventory
  };
};

const insertOneTimePreKeyBatch = async (
  userObjectId: Types.ObjectId,
  deviceId: number,
  identityType: IdentityNamespace,
  keys: UploadOneTimePreKeysInput['keys']
) => {
  const ecKeys = keys.filter((k) => k.type === 'ecPreKey');
  const kemKeys = keys.filter((k) => k.type === 'kemOneTimePreKey');

  const existingEcCount = await OneTimePreKeyModel.countDocuments({
    userId: userObjectId,
    deviceId,
    identityType,
    keyType: 'ec'
  });
  const existingKemCount = await OneTimePreKeyModel.countDocuments({
    userId: userObjectId,
    deviceId,
    identityType,
    keyType: 'kem'
  });

  const ecAllowance = Math.max(0, MAX_ONE_TIME_PREKEYS_PER_TYPE - existingEcCount);
  const kemAllowance = Math.max(0, MAX_ONE_TIME_PREKEYS_PER_TYPE - existingKemCount);

  const ops = [
    ...ecKeys.slice(0, ecAllowance).map((k) => ({
      updateOne: {
        filter: {
          userId: userObjectId,
          deviceId,
          identityType,
          keyType: 'ec' as const,
          keyId: k.keyId
        },
        update: {
          $setOnInsert: {
            publicKey: k.publicKey
          }
        },
        upsert: true
      }
    })),
    ...kemKeys.slice(0, kemAllowance).map((k) => ({
      updateOne: {
        filter: {
          userId: userObjectId,
          deviceId,
          identityType,
          keyType: 'kem' as const,
          keyId: k.keyId
        },
        update: {
          $setOnInsert: {
            publicKey: k.publicKey,
            signature: k.signature
          }
        },
        upsert: true
      }
    }))
  ];

  if (ops.length > 0) {
    await OneTimePreKeyModel.bulkWrite(ops, { ordered: false });
  }
};

export const uploadOneTimePreKeys = async (userId: string, input: UploadOneTimePreKeysInput) => {
  await ensureActiveOwnDevice(userId, input.deviceId);
  const userObjectId = new Types.ObjectId(userId);
  const identityType: IdentityNamespace = input.identityType ?? 'aci';

  await insertOneTimePreKeyBatch(userObjectId, input.deviceId, identityType, input.keys);
  return getPreKeyInventory(userId, input.deviceId, identityType);
};

export const getPreKeyInventory = async (
  userId: string,
  deviceId: number,
  identityType: IdentityNamespace = 'aci'
) => {
  const userObjectId = new Types.ObjectId(userId);

  const [signedPreKey, ecOneTimePreKeyCount, kemOneTimePreKeyCount] = await Promise.all([
    SignedPreKeyModel.findOne({ userId: userObjectId, deviceId, identityType }),
    OneTimePreKeyModel.countDocuments({
      userId: userObjectId,
      deviceId,
      identityType,
      keyType: 'ec'
    }),
    OneTimePreKeyModel.countDocuments({
      userId: userObjectId,
      deviceId,
      identityType,
      keyType: 'kem'
    })
  ]);

  return {
    ecSignedPreKey: signedPreKey
      ? {
          keyId: signedPreKey.keyId,
          publicKey: signedPreKey.publicKey,
          createdAt: signedPreKey.createdAt.getTime(),
          expiresAt: signedPreKey.expiresAt.getTime()
        }
      : null,
    kemLastResortPreKey:
      signedPreKey?.kyberPreKeyId !== undefined && signedPreKey.kyberPublicKey
        ? {
            keyId: signedPreKey.kyberPreKeyId,
            publicKey: signedPreKey.kyberPublicKey,
            createdAt: signedPreKey.createdAt.getTime(),
            expiresAt: signedPreKey.expiresAt.getTime()
          }
        : null,
    ecOneTimePreKeyCount,
    kemOneTimePreKeyCount
  };
};

export const getOwnDevices = async (userId: string) => {
  const devices = await DeviceModel.find({
    userId: new Types.ObjectId(userId)
  }).sort({ deviceId: 1 });

  return devices.map((d) => d.toJSON());
};

export const getUserActiveDevices = async (targetUserId: string) => {
  if (!Types.ObjectId.isValid(targetUserId)) {
    throw new ApiError(400, 'Invalid user ID.');
  }

  const userExists = await UserModel.exists({ _id: targetUserId });
  if (!userExists) {
    throw new ApiError(404, 'User not found.');
  }

  const devices = await DeviceModel.find({
    userId: new Types.ObjectId(targetUserId),
    status: 'active'
  }).sort({ deviceId: 1 });

  return devices.map((d) => d.toJSON());
};

export const fetchAndConsumePreKeyBundle = async (
  targetUserId: string,
  deviceId: number,
  identityType: IdentityNamespace = 'aci'
) => {
  if (!Types.ObjectId.isValid(targetUserId)) {
    throw new ApiError(400, 'Invalid user ID.');
  }
  if (!Number.isInteger(deviceId) || deviceId < 1) {
    throw new ApiError(400, 'Invalid device ID.');
  }

  const targetObjectId = new Types.ObjectId(targetUserId);

  const [device, signedPreKey] = await Promise.all([
    DeviceModel.findOne({
      userId: targetObjectId,
      deviceId,
      status: 'active'
    }),
    SignedPreKeyModel.findOne({
      userId: targetObjectId,
      deviceId,
      identityType
    })
  ]);

  if (!device || !signedPreKey) {
    throw new ApiError(404, 'Active encryption prekey bundle not found for this device.');
  }

  // Atomically consume at most 1 EC one-time prekey and 1 KEM one-time prekey
  const [ecOneTimePreKey, kemOneTimePreKey] = await Promise.all([
    OneTimePreKeyModel.findOneAndDelete(
      { userId: targetObjectId, deviceId, identityType, keyType: 'ec' },
      { sort: { createdAt: 1 } }
    ),
    OneTimePreKeyModel.findOneAndDelete(
      { userId: targetObjectId, deviceId, identityType, keyType: 'kem' },
      { sort: { createdAt: 1 } }
    )
  ]);

  return {
    userId: targetUserId,
    deviceId: device.deviceId,
    registrationId: device.registrationId,
    identity: {
      version: device.identityKey.version,
      x25519PublicKey: device.identityKey.x25519PublicKey,
      ed25519PublicKey: device.identityKey.ed25519PublicKey
    },
    ecSignedPreKey: {
      keyId: signedPreKey.keyId,
      publicKey: signedPreKey.publicKey,
      signature: signedPreKey.signature
    },
    ecOneTimePreKey: ecOneTimePreKey
      ? {
          keyId: ecOneTimePreKey.keyId,
          publicKey: ecOneTimePreKey.publicKey
        }
      : null,
    kemLastResortPreKey:
      signedPreKey.kyberPreKeyId !== undefined &&
      signedPreKey.kyberPublicKey &&
      signedPreKey.kyberSignature
        ? {
            keyId: signedPreKey.kyberPreKeyId,
            publicKey: signedPreKey.kyberPublicKey,
            signature: signedPreKey.kyberSignature
          }
        : null,
    kemOneTimePreKey:
      kemOneTimePreKey && kemOneTimePreKey.signature
        ? {
            keyId: kemOneTimePreKey.keyId,
            publicKey: kemOneTimePreKey.publicKey,
            signature: kemOneTimePreKey.signature
          }
        : null
  };
};

export const revokeOwnDevice = async (userId: string, deviceId: number) => {
  if (!Number.isInteger(deviceId) || deviceId < 1) {
    throw new ApiError(400, 'Invalid device ID.');
  }

  const userObjectId = new Types.ObjectId(userId);
  const device = await DeviceModel.findOne({ userId: userObjectId, deviceId });
  if (!device) {
    throw new ApiError(404, 'Device not found.');
  }

  device.status = 'revoked';
  device.revokedAt = new Date();
  await device.save();

  await Promise.all([
    SignedPreKeyModel.deleteMany({ userId: userObjectId, deviceId }),
    OneTimePreKeyModel.deleteMany({ userId: userObjectId, deviceId })
  ]);

  return device.toJSON();
};
