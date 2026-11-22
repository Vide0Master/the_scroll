import type { PostEmbedding } from '@the-scroll/types';
import { isLowEndDevice } from '../device';
import {
	MODEL_DIMENSIONS,
	MODEL_ID,
	type EmbedKind,
	type EmbedRequest,
	type EmbedResponse,
} from './protocol';

/** Turns text into a unit vector. Model code takes it as a parameter so tests can inject a fake. */
export type Embedder = (text: string, kind: EmbedKind) => Promise<number[]>;

// How long a post waits for the model. The first use downloads the weights, and a post must not
// hang on that: past this it is saved without an embedding and the model keeps loading.
const EMBED_TIMEOUT_MS = 4000;

let worker: Worker | undefined;
let nextID = 1;
const waiting = new Map<number, { resolve: (v: number[]) => void; reject: (e: Error) => void }>();

function startWorker(): Worker {
	const created = new Worker(new URL('./embedder.worker.ts', import.meta.url), {
		type: 'module',
	});

	created.onmessage = ({ data }: MessageEvent<EmbedResponse>) => {
		if ('progress' in data || 'runtime' in data) {
			return;
		}

		const request = waiting.get(data.id);
		waiting.delete(data.id);

		if (!request) {
			return;
		}

		if ('vector' in data) {
			request.resolve(data.vector);
		} else {
			request.reject(new Error(data.error));
		}
	};

	return created;
}

const workerEmbedder: Embedder = (text, kind) =>
	new Promise((resolve, reject) => {
		worker ??= startWorker();
		const id = nextID++;
		waiting.set(id, { resolve, reject });
		worker.postMessage({ id, text, kind } satisfies EmbedRequest);
	});

let embedder: Embedder = workerEmbedder;

/** Swaps the model for another embedder (tests, or an e2e run that must not download weights). */
export function setEmbedder(replacement: Embedder | null) {
	embedder = replacement ?? workerEmbedder;
}

// Dev builds only: lets a browser test swap in a fake embedder instead of downloading the model.
/* eslint-disable @typescript-eslint/naming-convention */
// Read loosely: this file is also loaded by Node unit tests, where `import.meta.env` is absent.
if ((import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV) {
	(globalThis as { __scrollSetEmbedder?: typeof setEmbedder }).__scrollSetEmbedder = setEmbedder;
}

/* eslint-enable @typescript-eslint/naming-convention */

/**
 * Starts loading the weights ahead of the first post, so posting does not wait for them. Skipped
 * on a weak device or data saver: the first post then times out without a vector and starts the load.
 */
export function warmUpEmbedder() {
	if (embedder === workerEmbedder && typeof Worker !== 'undefined' && !isLowEndDevice()) {
		void workerEmbedder('warm up', 'passage').catch(() => undefined);
	}
}

const isUnitVector = (vector: number[]) =>
	vector.length === MODEL_DIMENSIONS &&
	vector.every(Number.isFinite) &&
	Math.abs(Math.hypot(...vector) - 1) < 0.01;

/**
 * The embedding of a post's text, or null when there is none to send: no text, no worker, the
 * model not ready in time, or an output that is not a unit vector. A post never fails because of it.
 */
export async function embedPost(
	text: string,
	timeoutMs: number = EMBED_TIMEOUT_MS,
): Promise<PostEmbedding | null> {
	if (text.trim().length === 0) {
		return null;
	}

	try {
		const vector = await Promise.race([
			embedder(text.trim(), 'passage'),
			new Promise<never>((_, reject) =>
				setTimeout(() => reject(new Error('embedding timed out')), timeoutMs),
			),
		]);

		return isUnitVector(vector) ? { modelID: MODEL_ID, vector } : null;
	} catch {
		return null;
	}
}
