import { FastifyPluginAsync } from 'fastify';
import { createRateLimiter } from '@the-scroll/backend-core';
import { passwordSchema } from '../auth/auth.schemas';
import { changePassword, deleteAccount } from '../auth/auth.service';
import { MediaUsageError, type MediaUsageClient } from '@the-scroll/backend-core';
import { failResponse, okResponse } from '../../lib/response';
import { z } from 'zod';

const changePasswordSchema = z.object({
	currentPassword: z.string().min(1).max(128),
	newPassword: passwordSchema,
});

// Wrong current passwords per account; a right one clears the count. In this process only
// (shortcut: one instance, move to Redis with several).
const guessLimiter = createRateLimiter({ max: 5, windowMs: 15 * 60 * 1000 });

export interface AccountRoutesOptions {
	media: MediaUsageClient;
}

const deleteSchema = z.object({ password: z.string().min(1).max(128) });

export const accountRoutes: FastifyPluginAsync<AccountRoutesOptions> = async (fastify, options) => {
	fastify.put('/me/password', { preHandler: [fastify.authenticate] }, async (request, reply) => {
		const parsed = changePasswordSchema.safeParse(request.body);

		if (!parsed.success) {
			return reply
				.code(400)
				.send(
					failResponse(
						'malformed',
						'Both the current and a valid new password are needed.',
					),
				);
		}

		const userID = request.user!.userID;

		if (!guessLimiter.allow(userID)) {
			return reply.code(429).send({
				...failResponse('tooManyAttempts', 'Too many attempts. Try again later.'),
				retryAfter: 900,
			});
		}

		const result = await changePassword(
			userID,
			parsed.data.currentPassword,
			parsed.data.newPassword,
			request.cookies.accessToken!,
		);

		if (result === 'wrongPassword') {
			return reply
				.code(403)
				.send(failResponse('wrongPassword', 'The current password is wrong.'));
		}

		guessLimiter.reset(userID);
		return reply.code(200).send(okResponse());
	});

	// Irreversible, so it asks for the password again even with a valid session.
	fastify.delete('/me', { preHandler: [fastify.authenticate] }, async (request, reply) => {
		const parsed = deleteSchema.safeParse(request.body);

		if (!parsed.success) {
			return reply.code(400).send(failResponse('malformed', 'The password is needed.'));
		}

		const userID = request.user!.userID;

		if (!guessLimiter.allow(userID)) {
			return reply.code(429).send({
				...failResponse('tooManyAttempts', 'Too many attempts. Try again later.'),
				retryAfter: 900,
			});
		}

		try {
			const result = await deleteAccount(userID, parsed.data.password, options.media);

			if (result === 'wrongPassword') {
				return reply
					.code(403)
					.send(failResponse('wrongPassword', 'The password is wrong.'));
			}
		} catch (error) {
			request.log.error(error);

			return reply
				.code(error instanceof MediaUsageError ? 502 : 503)
				.send(
					failResponse(
						'deleteFailed',
						'The account could not be deleted right now. Nothing was lost; try again.',
					),
				);
		}

		reply.clearCookie('accessToken', { path: '/', httpOnly: true, sameSite: 'strict' });
		return reply.code(200).send(okResponse());
	});
};
