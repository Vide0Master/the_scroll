import { z } from 'zod';
import { config } from '../config/env';

const NORM_TOLERANCE = 0.01;

/**
 * A client-produced vector: right length for the model, finite numbers, L2 norm ~1. A fixed
 * length means nobody can look "closer" to every profile by scaling their vector up.
 */
export const embeddingSchema = z
	.strictObject({
		modelID: z.string().refine((id) => config.models.has(id), 'unknown model'),
		vector: z.array(z.number().finite()),
	})
	.superRefine((value, ctx) => {
		const dimensions = config.models.get(value.modelID);

		if (dimensions === undefined || value.vector.length !== dimensions) {
			ctx.addIssue({ code: 'custom', message: `vector must have ${dimensions} numbers` });
			return;
		}

		const norm = Math.sqrt(value.vector.reduce((sum, x) => sum + x * x, 0));

		if (Math.abs(norm - 1) > NORM_TOLERANCE) {
			ctx.addIssue({ code: 'custom', message: 'vector must have unit length' });
		}
	});
