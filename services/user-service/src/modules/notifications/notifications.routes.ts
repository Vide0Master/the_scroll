import { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { failResponse, okResponse } from '../../lib/response';
import { listNotifications, markRead } from './notifications.service';

// No body marks everything read; `ids` only those notifications.
const readSchema = z.strictObject({ ids: z.array(z.string().min(1).max(64)).max(100).optional() });

/** A user's own notifications: list, mark read, and a live stream. Registered under /notifications. */
export const notificationsRoutes: FastifyPluginAsync = async (fastify) => {
	const guard = { preHandler: [fastify.authenticate] };

	fastify.get('/', guard, async (request, reply) => {
		return reply.code(200).send(await listNotifications(request.user!.userID));
	});

	fastify.post('/read', guard, async (request, reply) => {
		const parsed = readSchema.safeParse(request.body ?? {});

		if (!parsed.success) {
			return reply.code(400).send(failResponse('malformed', 'Notification ids are invalid.'));
		}

		const unreadCount = await markRead(request.user!.userID, parsed.data.ids);
		return reply.code(200).send(okResponse({ unreadCount }));
	});
};
