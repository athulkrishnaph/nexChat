import { z } from 'zod';

export const createConversationSchema = z.object({
  participantId: z.string().min(1, 'Participant ID is required.').optional(),
  participantIds: z.array(z.string().min(1)).optional(),
  isGroup: z.boolean().optional(),
  name: z.string().trim().max(80).optional()
});

export const sendMessageSchema = z.object({
  content: z
    .string()
    .trim()
    .min(1, 'Message content cannot be empty.')
    .max(2000, 'Message cannot exceed 2000 characters.')
});

export const editMessageSchema = z.object({
  content: z
    .string()
    .trim()
    .min(1, 'Message content cannot be empty.')
    .max(2000, 'Message cannot exceed 2000 characters.')
});

export type CreateConversationInput = z.infer<typeof createConversationSchema>;
export type SendMessageInput = z.infer<typeof sendMessageSchema>;
export type EditMessageInput = z.infer<typeof editMessageSchema>;
