import { z } from 'zod';

export const updateProfileSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Display Name must be at least 2 characters.')
    .max(50, 'Display Name cannot exceed 50 characters.'),
  avatar: z
    .string()
    .trim()
    .max(500, 'Avatar URL cannot exceed 500 characters.')
    .optional()
    .or(z.literal('')),
  bio: z.string().trim().max(240, 'Bio cannot exceed 240 characters.').optional(),
  showActivityStatus: z.boolean().optional(),
  status: z.enum(['online', 'offline', 'away']).optional()
});

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
