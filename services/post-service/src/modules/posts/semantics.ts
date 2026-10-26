import { z } from 'zod';
import { POST_TOPICS_MAX } from '@the-scroll/types';

const SUM_TOLERANCE = 0.01;
const BATCH_MAX = 50;

// Shape only. Whether the model is known and the size fits it is vector-service's call.
const embeddingShape = z.strictObject({
	modelID: z.string().regex(/^[a-z0-9][a-z0-9._-]{0,63}$/),
	vector: z.array(z.number().finite()).min(2).max(4096),
});

/**
 * Topics are a distribution: weights are non-negative and sum to 1, so one cannot claim the
 * maximum for every topic, only trade weight between them.
 */
const topicsShape = z
	.array(
		z.strictObject({
			tag: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,31}$/),
			weight: z.number().min(0).max(1),
		}),
	)
	.min(1)
	.max(POST_TOPICS_MAX)
	.refine((topics) => new Set(topics.map((topic) => topic.tag)).size === topics.length)
	.refine(
		(topics) =>
			Math.abs(topics.reduce((sum, topic) => sum + topic.weight, 0) - 1) <= SUM_TOLERANCE,
	);

export const semanticsSchema = z.object({
	embedding: embeddingShape.optional(),
	topics: topicsShape.optional(),
});

/** Pointers to turn into posts: unique uuids, a bounded number. */
export const batchSchema = z.strictObject({
	ids: z
		.array(z.uuid())
		.min(1)
		.max(BATCH_MAX)
		.refine((ids) => new Set(ids).size === ids.length),
});
