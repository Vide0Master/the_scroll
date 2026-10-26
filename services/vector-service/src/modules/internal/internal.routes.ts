import { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { failResponse, okResponse, requireInternalToken } from '@the-scroll/backend-core';
import { config } from '../../config/env';
import { embeddingSchema } from '../../lib/vector';
import { deleteVector, upsertVector } from '../../lib/qdrant';

const postIDSchema = z.uuid();

/** Service-to-service routes, mounted at `/internal`, which no public proxy path reaches. */
export const internalRoutes: FastifyPluginAsync = async (fastify) => {
	fastify.addHook('preHandler', requireInternalToken(config.internalToken));

	fastify.post('/vectors/check', async (request, reply) => {
		const embedding = embeddingSchema.safeParse(request.body);

		return embedding.success
			? reply.code(200).send(okResponse())
			: reply.code(400).send(failResponse('invalidVector', 'Vector is invalid.'));
	});

	fastify.put('/vectors/:postID', async (request, reply) => {
		const postID = postIDSchema.safeParse((request.params as { postID: string }).postID);
		const embedding = embeddingSchema.safeParse(request.body);

		if (!postID.success || !embedding.success) {
			return reply.code(400).send(failResponse('invalidVector', 'Vector is invalid.'));
		}

		await upsertVector(embedding.data.modelID, postID.data, embedding.data.vector);
		return reply.code(200).send(okResponse());
	});

	fastify.delete('/vectors/:postID', async (request, reply) => {
		const postID = postIDSchema.safeParse((request.params as { postID: string }).postID);

		if (!postID.success) {
			return reply.code(400).send(failResponse('invalidVector', 'Post id is invalid.'));
		}

		await deleteVector(postID.data);
		return reply.code(200).send(okResponse());
	});
};
