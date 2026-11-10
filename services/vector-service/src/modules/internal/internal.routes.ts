import { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { failResponse, okResponse, requireInternalToken } from '@the-scroll/backend-core';
import { config } from '../../config/env';
import { embeddingSchema } from '../../lib/vector';
import { createIntegrity } from '../../lib/integrity';
import { deleteUnauditedOf, deleteVector, upsertVector } from '../../lib/qdrant';
import { createRedisReputations } from '../../lib/reputationStore';
import { createRepeatDetector, createVerdictCounter } from '../../lib/stats';
import { createWorkerVerifier } from '../../lib/verifierPool';

const postIDSchema = z.uuid();
// What the vector is claimed to describe, sent next to it so the server can check the claim.
const contextSchema = z.object({
	text: z.string().min(1).max(10_000).optional(),
	authorID: z.string().min(1).max(64).optional(),
});

const verdicts = createVerdictCounter(config.redisUrl);
const decide = createIntegrity({
	...config.verify,
	verifiedModelID: config.verify.modelID,
	embed: createWorkerVerifier(config.verify.modelDir),
	isRepeat: createRepeatDetector(config.redisUrl),
	count: verdicts.count,
	reputations: createRedisReputations(config.redisUrl),

	log: (message, details) => console.warn(`[integrity] ${message}`, details),
});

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
		const { text, authorID, ...vector } = (request.body ?? {}) as Record<string, unknown>;
		const embedding = embeddingSchema.safeParse(vector);
		const context = contextSchema.safeParse({ text, authorID });

		if (!postID.success || !embedding.success || !context.success) {
			return reply.code(400).send(failResponse('invalidVector', 'Vector is invalid.'));
		}

		const decision = await decide({
			...embedding.data,
			...context.data,
			postID: postID.data,
		});

		if (decision.index) {
			await upsertVector(embedding.data.modelID, postID.data, embedding.data.vector, {
				authorID: context.data.authorID,
				audited: decision.verdict === 'verified',
			});
		} else {
			// A replaced post must not keep the pointer of its earlier text.
			await deleteVector(postID.data);
		}

		if (
			decision.verdict === 'rejected' &&
			config.verify.mode === 'enforce' &&
			context.data.authorID
		) {
			await deleteUnauditedOf(context.data.authorID);
		}

		return reply.code(200).send(okResponse({ verdict: decision.verdict }));
	});

	/** How many posts got each verdict since the counters began. */
	fastify.get('/vectors/metrics', async (_request, reply) =>
		reply.code(200).send(okResponse({ verdicts: await verdicts.read() })),
	);

	fastify.delete('/vectors/:postID', async (request, reply) => {
		const postID = postIDSchema.safeParse((request.params as { postID: string }).postID);

		if (!postID.success) {
			return reply.code(400).send(failResponse('invalidVector', 'Post id is invalid.'));
		}

		await deleteVector(postID.data);
		return reply.code(200).send(okResponse());
	});
};
