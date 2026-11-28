import { FastifyPluginAsync } from 'fastify';
import { createSharedRateLimiter, redisUrlFromEnv } from '@the-scroll/backend-core';
import { changeEmailSchema, changeNameSchema, passwordSchema } from '../auth/auth.schemas';
import {
	changePassword,
	changeUserName,
	deleteAccount,
	requestEmailChange,
	type ChangeResult,
} from '../auth/auth.service';
import { MediaUsageError, type MediaUsageClient } from '@the-scroll/backend-core';
import { config } from '../../config/env';
import { failResponse, okResponse } from '../../lib/response';
import { z } from 'zod';

const changePasswordSchema = z.object({
	currentPassword: z.string().min(1).max(128),
	newPassword: passwordSchema,
});

// Wrong current passwords per account; a right one clears the count. Counted across all instances.
const guessLimiter = createSharedRateLimiter({
	name: 'account-guess',
	max: 5,
	windowMs: 15 * 60 * 1000,
	redisUrl: redisUrlFromEnv(),
});

export interface AccountRoutesOptions {
	media: MediaUsageClient;
}

/** Maps the outcome of a name/email change to its HTTP answer; `ok` returns null. */
function changeFailure(outcome: ChangeResult, taken: string) {
	switch (outcome.result) {
		case 'ok':
			return null;
		case 'wrongPassword':
			return [403, failResponse('wrongPassword', 'The password is wrong.')] as const;
		case 'taken':
			return [409, failResponse(taken, 'That one is already in use.')] as const;
		case 'blocked':
			return [409, failResponse('emailBlocked', 'That email cannot be used.')] as const;
		case 'same':
			return [400, failResponse('same', 'That is already yours.')] as const;
		case 'tooSoon':
			return [
				429,
				{
					...failResponse('tooSoon', 'This can be changed once a month.'),
					retryAfter: outcome.retryAfter,
				},
			] as const;
	}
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

		if (!(await guessLimiter.allow(userID))) {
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

		await guessLimiter.reset(userID);
		return reply.code(200).send(okResponse());
	});

	// Wrong passwords share the password-guess limit with the other account actions.
	fastify.put('/me/username', { preHandler: [fastify.authenticate] }, async (request, reply) => {
		const parsed = changeNameSchema.safeParse(request.body);

		if (!parsed.success) {
			return reply
				.code(400)
				.send(
					failResponse(
						'malformed',
						'A new name (3-32 characters) and the password are needed.',
					),
				);
		}

		const userID = request.user!.userID;

		if (!(await guessLimiter.allow(userID))) {
			return reply.code(429).send({
				...failResponse('tooManyAttempts', 'Too many attempts. Try again later.'),
				retryAfter: 900,
			});
		}

		const outcome = await changeUserName(userID, parsed.data.userName, parsed.data.password);
		const failure = changeFailure(outcome, 'usernameTaken');

		if (failure) {
			return reply.code(failure[0]).send(failure[1]);
		}

		await guessLimiter.reset(userID);
		return reply.code(200).send(okResponse());
	});

	// Sends a link to the new address; the email changes when it is opened (`/auth/email/confirm`).
	fastify.post('/me/email', { preHandler: [fastify.authenticate] }, async (request, reply) => {
		const parsed = changeEmailSchema.safeParse(request.body);

		if (!parsed.success) {
			return reply
				.code(400)
				.send(failResponse('malformed', 'A valid new email and the password are needed.'));
		}

		const userID = request.user!.userID;

		if (!(await guessLimiter.allow(userID))) {
			return reply.code(429).send({
				...failResponse('tooManyAttempts', 'Too many attempts. Try again later.'),
				retryAfter: 900,
			});
		}

		try {
			const outcome = await requestEmailChange(
				userID,
				parsed.data.email,
				parsed.data.password,
			);
			const failure = changeFailure(outcome, 'emailTaken');

			if (failure) {
				return reply.code(failure[0]).send(failure[1]);
			}
		} catch (error) {
			request.log.error(error);

			return reply
				.code(503)
				.send(failResponse('mailFailed', 'The email could not be sent. Try again later.'));
		}

		await guessLimiter.reset(userID);
		return reply.code(200).send(okResponse());
	});

	// Irreversible, so it asks for the password again even with a valid session.
	fastify.delete('/me', { preHandler: [fastify.authenticate] }, async (request, reply) => {
		const parsed = deleteSchema.safeParse(request.body);

		if (!parsed.success) {
			return reply.code(400).send(failResponse('malformed', 'The password is needed.'));
		}

		const userID = request.user!.userID;

		if (!(await guessLimiter.allow(userID))) {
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

		reply.clearCookie('accessToken', {
			path: '/',
			httpOnly: true,
			sameSite: 'strict',
			secure: config.cookieSecure,
		});
		return reply.code(200).send(okResponse());
	});
};
