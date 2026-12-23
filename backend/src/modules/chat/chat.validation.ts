import { z } from 'zod';

const rejectPlaintextFields = (val: Record<string, unknown>, ctx: z.RefinementCtx) => {
  const forbidden = ['content', 'plaintext', 'text', 'privateKey', 'secretKey'];
  for (const key of forbidden) {
    if (key in val && val[key] !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [key],
        message: `Plaintext or private key field "${key}" is forbidden on E2EE endpoints.`
      });
    }
  }
};

export const createConversationSchema = z.object({
  participantId: z.string().min(1, 'Participant ID is required.').optional(),
  participantIds: z.array(z.string().min(1)).optional(),
  isGroup: z.boolean().optional(),
  name: z.string().trim().max(80).optional()
});

export const protocolHeaderSchema = z
  .object({
    protocol: z.string().trim().min(1).max(64).default('signal-pqxdh-triple-ratchet'),
    version: z.number().int().min(1).default(1),
    messageType: z.enum(['prekey', 'ratchet', 'self']).optional(),
    counter: z.number().int().min(0).optional(),
    senderRegistrationId: z.number().int().min(1).optional(),
    hasAttachments: z.boolean().optional()
  })
  .passthrough();

export const encryptedEnvelopeSchema = z
  .object({
    recipientId: z.string().min(1, 'Recipient ID is required.'),
    recipientDeviceId: z.number().int().min(1).max(20),
    ciphertext: z.string().min(1, 'Ciphertext cannot be empty.').max(250000),
    protocolHeader: protocolHeaderSchema.optional(),
    messageType: z.enum(['prekey', 'ratchet', 'e2ee_self'])
  })
  .superRefine((val, ctx) => rejectPlaintextFields(val as unknown as Record<string, unknown>, ctx));

export const sendEncryptedMessageSchema = z
  .object({
    conversationId: z.string().min(1).optional(),
    clientMessageId: z.string().trim().min(8).max(128),
    senderDeviceId: z.number().int().min(1).max(20),
    forwarded: z.boolean().optional(),
    envelopes: z
      .array(encryptedEnvelopeSchema)
      .min(1, 'At least one encrypted device envelope is required.')
      .max(50)
  })
  .superRefine((val, ctx) => rejectPlaintextFields(val as unknown as Record<string, unknown>, ctx));

export const editEncryptedMessageSchema = z
  .object({
    senderDeviceId: z.number().int().min(1).max(20),
    envelopes: z
      .array(encryptedEnvelopeSchema)
      .min(1, 'At least one updated encrypted envelope is required.')
      .max(50)
  })
  .superRefine((val, ctx) => rejectPlaintextFields(val as unknown as Record<string, unknown>, ctx));

export const bulkDeleteMessagesSchema = z.object({
  messageIds: z.array(z.string().min(1)).min(1, 'Select at least one message.'),
  scope: z.enum(['me', 'everyone'])
});

export type CreateConversationInput = z.infer<typeof createConversationSchema>;
export type EncryptedEnvelopeInput = z.infer<typeof encryptedEnvelopeSchema>;
export type SendEncryptedMessageInput = z.infer<typeof sendEncryptedMessageSchema>;
export type EditEncryptedMessageInput = z.infer<typeof editEncryptedMessageSchema>;
export type BulkDeleteMessagesInput = z.infer<typeof bulkDeleteMessagesSchema>;
