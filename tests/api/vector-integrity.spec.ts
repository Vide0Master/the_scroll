import crypto from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { APIRequestContext } from '@playwright/test';
import { expect, test } from '../support/fixtures';
import { internalHeaders, vectorInternalUrl } from '../support/internal';
import { MODEL } from '../support/vectors';
import samples from '../support/chromeVectors.json' with { type: 'json' };

// The vectors in chromeVectors.json came out of a real Chrome. vector-service recomputes them with
// the student's weights, which live under the frontend's public/models (git-ignored).
const WEIGHTS = join(
	process.cwd(),
	'services/frontend-service/public/models/scroll-student-v4/onnx/model_quantized.onnx',
);

test.describe('vector integrity check', () => {
	test.skip(!existsSync(WEIGHTS), 'needs the student under public/models');

	// The verdict is reported by the internal route in every mode, so this holds in shadow too.
	async function put(
		request: APIRequestContext,
		postID: string,
		authorID: string,
		vector: number[],
		text: string,
	) {
		const response = await request.put(vectorInternalUrl(postID), {
			headers: internalHeaders,
			data: { modelID: MODEL, vector, text, authorID },
		});
		expect(response.status()).toBe(200);
		return (await response.json()).verdict as string;
	}

	test('a vector computed by real Chrome passes the server recomputation, in every script', async ({
		guestApi,
	}) => {
		test.setTimeout(120_000);
		const author = crypto.randomUUID();

		for (const { text, vector } of samples) {
			const postID = crypto.randomUUID();
			try {
				expect(await put(guestApi, postID, author, vector, text), text).toBe('verified');
			} finally {
				await guestApi.delete(vectorInternalUrl(postID), { headers: internalHeaders });
			}
		}
	});

	test('a valid-looking vector of another text is rejected', async ({ guestApi }) => {
		test.setTimeout(120_000);
		const postID = crypto.randomUUID();

		try {
			expect(
				await put(
					guestApi,
					postID,
					crypto.randomUUID(),
					samples[1].vector,
					samples[0].text,
				),
			).toBe('rejected');
		} finally {
			await guestApi.delete(vectorInternalUrl(postID), { headers: internalHeaders });
		}
	});

	test('a vector nudged towards another one is rejected even though it stays close', async ({
		guestApi,
	}) => {
		test.setTimeout(120_000);
		const [{ text, vector }, other] = samples;
		// 5% of the way to another post's vector: cosine to the honest one is still ~0.999.
		const nudged = vector.map((x, i) => x * 0.95 + other.vector[i] * 0.05);
		const norm = Math.hypot(...nudged);
		const postID = crypto.randomUUID();

		try {
			expect(
				await put(
					guestApi,
					postID,
					crypto.randomUUID(),
					nudged.map((x) => x / norm),
					text,
				),
			).toBe('rejected');
		} finally {
			await guestApi.delete(vectorInternalUrl(postID), { headers: internalHeaders });
		}
	});
});
