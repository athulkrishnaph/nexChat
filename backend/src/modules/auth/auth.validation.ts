import { z } from 'zod';

export const registerSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Full Name must be at least 2 characters.')
    .max(50, 'Full Name cannot exceed 50 characters.'),
  email: z.string().trim().email('Please enter a valid email address.').toLowerCase(),
  password: z
    .string()
    .min(6, 'Password must be at least 6 characters.')
    .max(100, 'Password cannot exceed 100 characters.')
});

export const loginSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address.').toLowerCase(),
  password: z.string().min(6, 'Password must be at least 6 characters.')
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
