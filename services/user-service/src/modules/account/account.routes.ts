import { FastifyPluginAsync } from 'fastify';
import { createRateLimiter } from '@the-scroll/backend-core';
import { passwordSchema } from '../auth/auth.schemas';
import { changePassword } from '../auth/auth.service';
import { failResponse, okResponse } from '../../lib/response';
import { z } from 'zod';

const changePasswordSchema = z.object({
	currentPassword: z.string().min(1).max(128),
	newPassword: passwordSchema,
});

// Wrong current passwords per account; a right one clears the count. In this process only
// (shortcut: one instance, move to Redis with several).
const guessLimiter = createRateLimiter({ max: 5, windowMs: 15 * 60 * 1000 });

export const accountRoutes: FastifyPluginAsync = async (fastify) => {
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
};
