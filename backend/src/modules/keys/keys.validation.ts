import { z } from 'zod';

const base64PublicField = (maxLen = 4096) =>
  z.string().trim().min(16).max(maxLen);

const rejectPrivateKeyFields = (obj: Record<string, unknown>, ctx: z.RefinementCtx) => {
  const forbiddenKeys = [
    'privateKey',
    'secretKey',
    'signingPrivateKey',
    'dhPrivateKey',
    'databaseKey',
    'sessionKey',
    'plaintext',
    'content'
  ];

  const inspectObject = (val: unknown, path: (string | number)[]) => {
    if (!val || typeof val !== 'object') {
      return;
    }
    if (Array.isArray(val)) {
      val.forEach((item, idx) => inspectObject(item, [...path, idx]));
      return;
    }
    for (const [key, child] of Object.entries(val as Record<string, unknown>)) {
      if (forbiddenKeys.includes(key)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [...path, key],
          message: `Forbidden field "${key}": private keys and plaintext must never be sent to the server.`
        });
      } else {
        inspectObject(child, [...path, key]);
      }
    }
  };

  inspectObject(obj, []);
};

export const compositeIdentitySchema = z
  .object({
    version: z.literal(1),
    x25519PublicKey: base64PublicField(256),
    ed25519PublicKey: base64PublicField(256)
  })
  .strict();

export const signedPreKeyInputSchema = z
  .object({
    keyId: z.number().int().min(0),
    publicKey: base64PublicField(512),
    signature: base64PublicField(512),
    expiresAt: z.number().int().positive().optional()
  })
  .strict();

export const kemLastResortPreKeyInputSchema = z
  .object({
    keyId: z.number().int().min(0),
    publicKey: base64PublicField(4096),
    signature: base64PublicField(512)
  })
  .strict();

export const oneTimePreKeyUploadItemSchema = z
  .object({
    type: z.enum(['ecPreKey', 'kemOneTimePreKey']),
    keyId: z.number().int().min(0),
    publicKey: base64PublicField(4096),
    signature: base64PublicField(512).optional()
  })
  .strict();

export const publishKeysSchema = z
  .object({
    deviceId: z.number().int().min(1).max(20).optional(),
    deviceName: z.string().trim().min(1).max(100).optional(),
    deviceType: z.enum(['web', 'desktop', 'mobile', 'tablet']).optional(),
    registrationId: z.number().int().min(1).max(65535),
    identityKey: compositeIdentitySchema,
    identityCommitment: z.string().trim().max(256).optional(),
    identityType: z.enum(['aci', 'pni']).optional(),
    ecSignedPreKey: signedPreKeyInputSchema,
    kemLastResortPreKey: kemLastResortPreKeyInputSchema.optional(),
    oneTimePreKeys: z.array(oneTimePreKeyUploadItemSchema).max(200).optional()
  })
  .superRefine((val, ctx) => rejectPrivateKeyFields(val as unknown as Record<string, unknown>, ctx));

export const uploadOneTimePreKeysSchema = z
  .object({
    deviceId: z.number().int().min(1).max(20),
    identityType: z.enum(['aci', 'pni']).optional(),
    keys: z.array(oneTimePreKeyUploadItemSchema).min(1).max(200)
  })
  .superRefine((val, ctx) => rejectPrivateKeyFields(val as unknown as Record<string, unknown>, ctx));

export type PublishKeysInput = z.infer<typeof publishKeysSchema>;
export type UploadOneTimePreKeysInput = z.infer<typeof uploadOneTimePreKeysSchema>;
