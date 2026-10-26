/** Recorded with every vector and checked by vector-service (`VECTOR_MODELS` in `.env`). */
export const MODEL_ID = 'e5-small-q8-v1';
export const MODEL_DIMENSIONS = 384;
/** Hugging Face repo of the ONNX weights; transformers.js fetches and caches them in the browser. */
export const MODEL_REPO = 'Xenova/multilingual-e5-small';

/** e5 models were trained with these prefixes: posts are "passages", feed requests "queries". */
export type EmbedKind = 'passage' | 'query';

export interface EmbedRequest {
	id: number;
	text: string;
	kind: EmbedKind;
}

export type EmbedResponse = { id: number; vector: number[] } | { id: number; error: string };
