import 'dotenv/config';
import process from 'node:process';
import { resolve } from 'node:path';
import { redisUrlFromEnv } from '@the-scroll/backend-core';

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

const VERIFY_MODES = ['off', 'shadow', 'enforce'] as const;
export type VerifyMode = (typeof VERIFY_MODES)[number];

function parseVerifyMode(raw: string | undefined): VerifyMode {
	const mode = (raw ?? 'enforce') as VerifyMode;

	if (!VERIFY_MODES.includes(mode)) {
		throw new Error(`VECTOR_VERIFY must be one of ${VERIFY_MODES.join(', ')}`);
	}

	return mode;
}

export const config = {
	qdrantUrl: process.env.QDRANT_URL ?? 'http://localhost:6333',
	models: parseModels(process.env.VECTOR_MODELS),
	// A search carries a vector derived from someone's profile; capping them limits how fast
	// anyone can probe the index (or leak their own interests by hammering it).
	searchesPerMinute: Number(process.env.VECTOR_SEARCHES_PER_MINUTE ?? 60),
	// Shared secret of the service-to-service routes; without it they reject every call.
	internalToken: process.env.INTERNAL_API_TOKEN,
	// Stage F: the server recomputes a post's vector from its text, only to check the client's.
	// `shadow` logs mismatches and indexes anyway; `enforce` leaves a failing vector out of the index.
	verify: {
		mode: parseVerifyMode(process.env.VECTOR_VERIFY),
		// The one model the server can recompute, and the folder with its tokenizer and weights.
		modelID: process.env.VERIFIER_MODEL_ID ?? 'scroll-student-v4-q8',
		modelDir: resolve(
			process.env.VERIFIER_MODEL_DIR ?? '../frontend-service/public/models/scroll-student-v4',
		),
		// Honest clients differ from the server's WASM run by about 1e-6 in cosine (measured in
		// Chrome, Firefox, WebKit and on a phone), so a forger can move a similarity by at most
		// sqrt(2 - 2 * 0.9999) = 0.014.
		minCosine: Number(process.env.VECTOR_VERIFY_MIN_COSINE ?? 0.9999),
		// Share of posts re-checked for an account that has earned trust; the rest are accepted as is.
		trustedAuditRate: Number(process.env.VECTOR_TRUSTED_AUDIT_RATE ?? 0.01),
		// Passed checks in a row before an account counts as trusted; a failed check resets it.
		trustAfter: Number(process.env.VECTOR_TRUST_AFTER ?? 20),
	},
	redisUrl: redisUrlFromEnv(),
};
