import { FastifyPluginAsync } from 'fastify';
import { createSharedRateLimiter, redisUrlFromEnv } from '@the-scroll/backend-core';
import { MESSAGE_MAX_LENGTH, MESSAGE_REPORT_REASON_MAX_LENGTH } from '@the-scroll/types';
import { z } from 'zod';
import { failResponse, okResponse } from '../../lib/response';
import {
	confirmDelivered,
	countUnreadMessages,
	deleteMessage,
	editMessage,
	reportMessage,
	searchMessages,
	sendTyping,
	getThread,
	listConversations,
	markThreadRead,
	sendMessage,
} from './messages.service';

const sendSchema = z.strictObject({ content: z.string().trim().min(1).max(MESSAGE_MAX_LENGTH) });

const deliveredSchema = z.strictObject({
	messageIDs: z.array(z.string().min(1).max(64)).min(1).max(50),
});
const reportSchema = z.strictObject({
	reason: z.string().trim().max(MESSAGE_REPORT_REASON_MAX_LENGTH).optional(),
});

// A typing signal every half second is plenty; more is noise.
const typingLimiter = createSharedRateLimiter({
	name: 'message-typing',
	max: 20,
	windowMs: 10 * 1000,
	redisUrl: redisUrlFromEnv(),
});

// 30 messages a minute per sender, counted across all instances.
const sendLimiter = createSharedRateLimiter({
	name: 'message-send',
	max: 30,
	windowMs: 60 * 1000,
	redisUrl: redisUrlFromEnv(),
});

// eslint-disable-next-line @typescript-eslint/naming-convention
type NameParams = { Params: { userName: string } };

/** Direct messages between two accounts. Registered under /messages. */
export const messagesRoutes: FastifyPluginAsync = async (fastify) => {
	const guard = { preHandler: [fastify.authenticate] };

	fastify.get('/', guard, async (request, reply) => {
		const viewerID = request.user!.userID;

		return reply.code(200).send(
			okResponse({
				conversations: await listConversations(viewerID),
				unreadCount: await countUnreadMessages(viewerID),
			}),
		);
	});

	fastify.get<
		NameParams & {
			// eslint-disable-next-line @typescript-eslint/naming-convention
			Querystring: { cursor?: string };
		}
	>('/with/:userName', guard, async (request, reply) => {
		const { cursor } = request.query;

		if (cursor && Number.isNaN(new Date(cursor).getTime())) {
			return reply.code(400).send(failResponse('invalidCursor', 'The cursor is not valid.'));
		}

		const thread = await getThread(request.user!.userID, request.params.userName, cursor);

		return thread
			? reply.code(200).send(okResponse(thread))
			: reply.code(404).send(failResponse('noUser', 'User not found.'));
	});

	fastify.post<NameParams>('/with/:userName', guard, async (request, reply) => {
		const parsed = sendSchema.safeParse(request.body);

		if (!parsed.success) {
			return reply
				.code(400)
				.send(
					failResponse(
						'malformed',
						`A message is 1 to ${MESSAGE_MAX_LENGTH} characters.`,
					),
				);
		}

		const senderID = request.user!.userID;

		if (!(await sendLimiter.allow(senderID))) {
			return reply.code(429).send({
				...failResponse('tooManyAttempts', 'Too many messages. Try again in a minute.'),
				retryAfter: 60,
			});
		}

		const result = await sendMessage(senderID, request.params.userName, parsed.data.content);

		if ('message' in result) {
			return reply.code(200).send(okResponse({ message: result.message }));
		}

		if (result.error === 'notFound') {
			return reply.code(404).send(failResponse('noUser', 'User not found.'));
		}

		if (result.error === 'self') {
			return reply.code(400).send(failResponse('self', 'You cannot message yourself.'));
		}

		return result.error === 'system'
			? reply
					.code(403)
					.send(failResponse('systemAccount', 'This account does not take messages.'))
			: reply.code(403).send(failResponse('blocked', 'You cannot message this account.'));
	});

	fastify.post<NameParams>('/with/:userName/typing', guard, async (request, reply) => {
		if (!(await typingLimiter.allow(request.user!.userID))) {
			return reply.code(429).send(failResponse('tooManyAttempts', 'Slow down.'));
		}

		return (await sendTyping(request.user!.userID, request.params.userName))
			? reply.code(200).send(okResponse())
			: reply.code(404).send(failResponse('noUser', 'User not found.'));
	});

	// eslint-disable-next-line @typescript-eslint/naming-convention
	fastify.get<{ Querystring: { q?: string } }>('/search', guard, async (request, reply) => {
		const query = (request.query.q ?? '').trim().slice(0, 100);

		return reply
			.code(200)
			.send(okResponse({ hits: await searchMessages(request.user!.userID, query) }));
	});

	fastify.post('/delivered', guard, async (request, reply) => {
		const parsed = deliveredSchema.safeParse(request.body);

		if (!parsed.success) {
			return reply.code(400).send(failResponse('malformed', 'Message ids are invalid.'));
		}

		await confirmDelivered(request.user!.userID, parsed.data.messageIDs);
		return reply.code(200).send(okResponse());
	});

	// eslint-disable-next-line @typescript-eslint/naming-convention
	fastify.put<{ Params: { id: string } }>('/:id', guard, async (request, reply) => {
		const parsed = sendSchema.safeParse(request.body);

		if (!parsed.success) {
			return reply.code(400).send(failResponse('malformed', 'The message is invalid.'));
		}

		if (!(await sendLimiter.allow(request.user!.userID))) {
			return reply.code(429).send(failResponse('tooManyAttempts', 'Too many changes.'));
		}

		const result = await editMessage(
			request.user!.userID,
			request.params.id,
			parsed.data.content,
		);

		// One answer for a missing message and someone else's.
		return result.ok
			? reply.code(200).send(okResponse({ message: result.message }))
			: reply.code(404).send(failResponse('notFound', 'Message not found.'));
	});

	// eslint-disable-next-line @typescript-eslint/naming-convention
	fastify.delete<{ Params: { id: string } }>('/:id', guard, async (request, reply) => {
		const result = await deleteMessage(request.user!.userID, request.params.id);

		return result.ok
			? reply.code(200).send(okResponse())
			: reply.code(404).send(failResponse('notFound', 'Message not found.'));
	});

	// eslint-disable-next-line @typescript-eslint/naming-convention
	fastify.post<{ Params: { id: string } }>('/:id/report', guard, async (request, reply) => {
		const parsed = reportSchema.safeParse(request.body ?? {});

		if (!parsed.success) {
			return reply.code(400).send(failResponse('malformed', 'The reason is invalid.'));
		}

		const result = await reportMessage(
			request.user!.userID,
			request.params.id,
			parsed.data.reason,
		);

		if (result === 'notFound') {
			return reply.code(404).send(failResponse('notFound', 'Message not found.'));
		}

		return result === 'duplicate'
			? reply
					.code(409)
					.send(failResponse('alreadyReported', 'You already reported this message.'))
			: reply.code(200).send(okResponse());
	});

	fastify.post<NameParams>('/with/:userName/read', guard, async (request, reply) => {
		const unreadCount = await markThreadRead(request.user!.userID, request.params.userName);

		return unreadCount === null
			? reply.code(404).send(failResponse('noUser', 'User not found.'))
			: reply.code(200).send(okResponse({ unreadCount }));
	});
};
