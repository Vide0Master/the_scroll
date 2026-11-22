import { z } from 'zod';

export const passwordSchema = z.string().min(8).max(128);

export const userNameSchema = z.string().trim().min(3).max(32);

export const registerSchema = z.object({
	email: z.email(),
	username: userNameSchema,
	password: passwordSchema,
	replacesID: z.uuid().optional(),
});

export const pendingIdSchema = z.object({ id: z.uuid() });

export const forgotSchema = z.object({ email: z.email() });

export const resetSchema = z.object({
	token: z.string().min(16).max(128),
	password: passwordSchema,
});

export const verifySchema = z.object({ token: z.string().min(16).max(128) });

export const changeNameSchema = z.object({
	userName: userNameSchema,
	password: z.string().min(1).max(128),
});

export const changeEmailSchema = z.object({
	email: z.email(),
	password: z.string().min(1).max(128),
});
