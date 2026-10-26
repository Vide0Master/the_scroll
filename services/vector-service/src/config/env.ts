import 'dotenv/config';
import process from 'node:process';

const MODEL_ID = /^[a-z0-9][a-z0-9._-]{0,63}$/;

/** `modelID:dimensions,...`. A model outside this list is refused, so models never mix. */
function parseModels(raw: string | undefined): Map<string, number> {
	const models = new Map<string, number>();

	for (const entry of (raw ?? '').split(',').filter(Boolean)) {
		const [modelID, size] = entry.trim().split(':');
		const dimensions = Number(size);

		if (!MODEL_ID.test(modelID) || !Number.isInteger(dimensions) || dimensions < 2) {
			throw new Error(`VECTOR_MODELS entry "${entry}" must look like modelID:dimensions`);
		}

		models.set(modelID, dimensions);
	}

	if (models.size === 0) {
		throw new Error('VECTOR_MODELS is undefined or empty');
	}

	return models;
}

export const config = {
	qdrantUrl: process.env.QDRANT_URL ?? 'http://localhost:6333',
	models: parseModels(process.env.VECTOR_MODELS),
	// Shared secret of the service-to-service routes; without it they reject every call.
	internalToken: process.env.INTERNAL_API_TOKEN,
};
