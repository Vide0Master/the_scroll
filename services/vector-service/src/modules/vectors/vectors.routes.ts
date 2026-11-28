import { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import {
	createSharedRateLimiter,
	failResponse,
	okResponse,
	redisUrlFromEnv,
} from '@the-scroll/backend-core';
import { config } from '../../config/env';
import { embeddingSchema } from '../../lib/vector';
import { searchVectors } from '../../lib/qdrant';

const MAX_LIMIT = 50;

const searchLimiter = createSharedRateLimiter({
	name: 'vector-search',
	max: config.searchesPerMinute,
	windowMs: 60_000,
	redisUrl: redisUrlFromEnv(),
});

const searchSchema = z.object({ limit: z.number().int().min(1).max(MAX_LIMIT).default(20) });

export const vectorRoutes: FastifyPluginAsync = async (fastify) => {
	/** Posts nearest to a vector. The server only measures distance; what it means is the client's. */
	fastify.post('/search', { preHandler: [fastify.authenticate] }, async (request, reply) => {
		if (!(await searchLimiter.allow(request.userID!))) {
			return reply
				.code(429)
				.send(failResponse('tooManyRequests', 'Too many searches, try again in a minute.'));
		}

		const { limit, ...rest } = (request.body ?? {}) as Record<string, unknown>;
		const embedding = embeddingSchema.safeParse(rest);
		const options = searchSchema.safeParse({ limit });

		if (!embedding.success || !options.success) {
			return reply.code(400).send(failResponse('invalidVector', 'Vector is invalid.'));
		}

		const candidates = await searchVectors(
			embedding.data.modelID,
			embedding.data.vector,
			options.data.limit,
		);

		return reply.code(200).send(okResponse({ candidates }));
	});
};
