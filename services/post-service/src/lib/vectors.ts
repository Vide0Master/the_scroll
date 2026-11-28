import {
	EVENT_STREAMS,
	INTERNAL_TOKEN_HEADER,
	type EventPublisher,
} from '@the-scroll/backend-core';
import type { PostEmbedding } from '@the-scroll/types';

export type EmbeddingCheck = 'ok' | 'invalid' | 'unavailable';

/** `isViolation`: vector-service enforced its check and the vector did not match the text. */
export interface VectorPutOutcome {
	isViolation: boolean;
}

export interface AuditResult {
	result: 'match' | 'mismatch' | 'unverifiable';
	cosine?: number;
}

export interface VectorOrigin {
	text: string;
	authorID: string;
}

/** Pointer storage of vector-service. Only the pointer is kept there; the post stays here. */
export interface VectorClient {
	/** Is this vector one that vector-service would accept (known model, size, unit length)? */
	check(embedding: PostEmbedding): Promise<EmbeddingCheck>;
	/** `text` and `authorID` let vector-service check that the vector really describes the text. */
	put(postID: string, embedding: PostEmbedding, origin: VectorOrigin): Promise<VectorPutOutcome>;
	/** A moderator's audit: does the stored vector of this post match its text? */
	audit(postID: string, text: string): Promise<AuditResult>;
	remove(postID: string): Promise<void>;
}

/**
 * Best effort by design, like the notifier: a post stays valid without its pointer (it just
 * cannot be found by similarity), so an unreachable vector-service never fails a post write.
 */
export function createVectorClient(options: {
	url?: string;
	token?: string;
	events?: EventPublisher;
}): VectorClient {
	async function call(method: string, path: string, body?: unknown) {
		if (!options.url || !options.token) {
			return null;
		}

		try {
			return await fetch(`${options.url}/internal/vectors${path}`, {
				method,
				headers: {
					[INTERNAL_TOKEN_HEADER]: options.token,
					// Fastify refuses a JSON content type on a request without a body.
					// eslint-disable-next-line @typescript-eslint/naming-convention
					...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
				},
				body: body === undefined ? undefined : JSON.stringify(body),
			});
		} catch (error) {
			console.error('Vector-service is unreachable:', error);
			return null;
		}
	}

	return {
		async check(embedding) {
			const response = await call('POST', '/check', embedding);

			if (!response) {
				return 'unavailable';
			}

			return response.ok ? 'ok' : response.status === 400 ? 'invalid' : 'unavailable';
		},
		async put(postID, embedding, origin) {
			const response = await call('PUT', `/${postID}`, { ...embedding, ...origin });

			if (response && !response.ok) {
				console.error(`Vector for ${postID} was refused: status ${response.status}`);
				return { isViolation: false };
			}

			const body = (await response?.json().catch(() => null)) as {
				isViolation?: boolean;
			} | null;

			return { isViolation: body?.isViolation === true };
		},
		async audit(postID, text) {
			const response = await call('POST', `/${postID}/audit`, { text });
			const body = response?.ok
				? ((await response.json().catch(() => null)) as AuditResult | null)
				: null;

			return body?.result ? body : { result: 'unverifiable' };
		},
		async remove(postID) {
			// Nobody waits for the answer of a removal, so it is queued when Redis can take it.
			if (await options.events?.publish(EVENT_STREAMS.vectorRemoved, { postID })) {
				return;
			}

			const response = await call('DELETE', `/${postID}`);

			if (response && !response.ok) {
				console.error(`Vector of ${postID} was not removed: status ${response.status}`);
			}
		},
	};
}
