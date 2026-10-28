/** Recorded with every vector and checked by vector-service (`VECTOR_MODELS` in `.env`). */
export const MODEL_ID = 'scroll-student-v3-q8';
export const MODEL_DIMENSIONS = 384;
/**
 * Folder of the distilled student under `public/models/` (git-ignored, copied from `ml/runs/<n>/web`
 * by hand); transformers.js caches it in the browser. Without it posts are saved without a vector.
 */
export const MODEL_PATH = 'scroll-student-v3';

/** Posts are "passages", feed requests "queries". The student has no prefixes, but callers keep the distinction. */
export type EmbedKind = 'passage' | 'query';

export interface EmbedRequest {
	id: number;
	text: string;
	kind: EmbedKind;
}

export type EmbedResponse = { id: number; vector: number[] } | { id: number; error: string };
