/** Recorded with every vector and checked by vector-service (`VECTOR_MODELS` in `.env`). */
export const MODEL_ID = 'scroll-student-v4-q8';
export const MODEL_DIMENSIONS = 384;
/**
 * Folder of the distilled student under `public/models/` (git-ignored, copied from `ml/runs/<n>/web`
 * by hand); transformers.js caches it in the browser. Without it posts are saved without a vector.
 */
export const MODEL_PATH = 'scroll-student-v4';

/** Posts are "passages", feed requests "queries". The student has no prefixes, but callers keep the distinction. */
export type EmbedKind = 'passage' | 'query';

export interface EmbedRequest {
	id: number;
	text: string;
	kind: EmbedKind;
}

/** Loading progress of transformers.js (`initiate`, `download`, `progress`, `done`, `ready`); the benchmark reads it. */
export interface EmbedProgress {
	progress: { status: string; file?: string; loaded?: number; total?: number };
}

/** What the model actually runs on, reported once after loading (the benchmark records it). */
export interface EmbedRuntime {
	runtime: {
		/** transformers.js is not asked for another device, so this is its browser default. */
		device: string;
		dtype: string;
		numThreads: number | null;
		simd: boolean | null;
		proxy: boolean | null;
		transformers: string | null;
		onnxruntime: string | null;
		crossOriginIsolated: boolean;
	};
}

export type EmbedResponse =
	{ id: number; vector: number[] } | { id: number; error: string } | EmbedProgress | EmbedRuntime;
