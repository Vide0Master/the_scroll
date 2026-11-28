import { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { requireInternalToken } from '@the-scroll/backend-core';
import { MESSAGE_MAX_LENGTH } from '@the-scroll/types';
import { sendSystemMessage } from '../../lib/systemAccount';
import { config } from '../../config/env';
import { prisma } from '../../lib/prisma';
import { failResponse, okResponse } from '../../lib/response';
import { isBlockedEitherWay } from '../blocks/blocks.service';
import { applyMailResult } from '../auth/auth.service';
import { countUnreadMessages } from '../messages/messages.service';
import { countUnread, createNotification } from './notifications.service';

export const batchSchema = z.strictObject({
	items: z
		.array(
			z.strictObject({
				recipientID: z.string().min(1).max(64),
				actorID: z.string().min(1).max(64),
				type: z.enum(['REPLY', 'MENTION', 'LIKE', 'REPOST']),
				postID: z.string().min(1).max(64),
			}),
		)
		.max(50),
});

export const systemMessageSchema = z.strictObject({
	recipientID: z.string().min(1).max(64),
	text: z.string().min(1).max(MESSAGE_MAX_LENGTH),
});

const mailResultSchema = z.strictObject({
	kind: z.enum(['verification', 'emailChange']),
	refID: z.string().min(1).max(64),
	ok: z.boolean(),
	error: z.string().max(500).optional(),
});

/**
 * Service-to-service routes, under /internal (never proxied to browsers). post-service reports
 * replies, mentions and likes here; follows are created by user-service itself.
 */
export const internalRoutes: FastifyPluginAsync = async (fastify) => {
	fastify.post(
		'/notifications',
		{ preHandler: [requireInternalToken(config.internalApiToken)] },
		async (request, reply) => {
			const parsed = batchSchema.safeParse(request.body);

			if (!parsed.success) {
				return reply
					.code(400)
					.send(failResponse('malformed', 'Notifications are invalid.'));
			}

			// One unknown account must not sink the rest of the batch.
			await Promise.allSettled(parsed.data.items.map((item) => createNotification(item)));

			return reply.code(200).send(okResponse());
		},
	);

	// First `unread` event of realtime-service's stream.
	// eslint-disable-next-line @typescript-eslint/naming-convention
	fastify.get<{ Params: { userID: string } }>(
		'/unread/:userID',
		{ preHandler: [requireInternalToken(config.internalApiToken)] },
		async (request, reply) => {
			const { userID } = request.params;

			return reply.code(200).send({
				unreadCount: await countUnread(userID),
				unreadMessages: await countUnreadMessages(userID),
			});
		},
	);

	// The same as the `systemMessages` stream, for callers without Redis.
	fastify.post(
		'/system-messages',
		{ preHandler: [requireInternalToken(config.internalApiToken)] },
		async (request, reply) => {
			const parsed = systemMessageSchema.safeParse(request.body);

			if (!parsed.success) {
				return reply.code(400).send(failResponse('malformed', 'The notice is invalid.'));
			}

			await sendSystemMessage(parsed.data.recipientID, parsed.data.text);
			return reply.code(200).send(okResponse());
		},
	);

	// The mail worker's report on a registration or email-change mail.
	fastify.post(
		'/mail-result',
		{ preHandler: [requireInternalToken(config.internalApiToken)] },
		async (request, reply) => {
			const parsed = mailResultSchema.safeParse(request.body);

			if (!parsed.success) {
				return reply.code(400).send(failResponse('malformed', 'The report is invalid.'));
			}

			const { kind, refID, ok, error } = parsed.data;
			await applyMailResult(kind, refID, ok, error);

			return reply.code(200).send(okResponse());
		},
	);

	// Housekeeping for the jobs worker: rows whose time is up are useless and hold single-use hashes.
	fastify.post(
		'/purge',
		{ preHandler: [requireInternalToken(config.internalApiToken)] },
		async (_request, reply) => {
			const now = new Date();
			const expired = { expiresAt: { lt: now } };
			const [registrations, resets, emailChanges, sessions] = await Promise.all([
				prisma.pendingRegistration.deleteMany({ where: expired }),
				prisma.passwordReset.deleteMany({ where: expired }),
				prisma.emailChange.deleteMany({ where: expired }),
				prisma.session.deleteMany({ where: expired }),
			]);

			return reply.code(200).send(
				okResponse({
					registrations: registrations.count,
					resets: resets.count,
					emailChanges: emailChanges.count,
					sessions: sessions.count,
				}),
			);
		},
	);

	// Is there a block between these two accounts, in either direction? For replies in post-service.
	// eslint-disable-next-line @typescript-eslint/naming-convention
	fastify.get<{ Querystring: { a?: string; b?: string } }>(
		'/blocks/check',
		{ preHandler: [requireInternalToken(config.internalApiToken)] },
		async (request, reply) => {
			const { a, b } = request.query;

			if (!a || !b || a.length > 64 || b.length > 64) {
				return reply
					.code(400)
					.send(failResponse('malformed', 'Two account ids are needed.'));
			}

			return reply.code(200).send(okResponse({ isBlocked: await isBlockedEitherWay(a, b) }));
		},
	);
};
