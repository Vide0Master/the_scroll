import { FastifyPluginAsync } from 'fastify';
import { createSharedRateLimiter, redisUrlFromEnv } from '@the-scroll/backend-core';
import { MESSAGE_MAX_LENGTH } from '@the-scroll/types';
import { z } from 'zod';
import { failResponse, okResponse } from '../../lib/response';
import {
	countUnreadMessages,
	getThread,
	listConversations,
	markThreadRead,
	sendMessage,
} from './messages.service';

const sendSchema = z.strictObject({ content: z.string().trim().min(1).max(MESSAGE_MAX_LENGTH) });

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

		return result.error === 'self'
			? reply.code(400).send(failResponse('self', 'You cannot message yourself.'))
			: reply.code(403).send(failResponse('blocked', 'You cannot message this account.'));
	});

	fastify.post<NameParams>('/with/:userName/read', guard, async (request, reply) => {
		const unreadCount = await markThreadRead(request.user!.userID, request.params.userName);

		return unreadCount === null
			? reply.code(404).send(failResponse('noUser', 'User not found.'))
			: reply.code(200).send(okResponse({ unreadCount }));
	});
};
