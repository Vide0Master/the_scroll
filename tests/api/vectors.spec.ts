import crypto from 'node:crypto';
import { API_URL } from '../support/env';
import { expect, test } from '../support/fixtures';
import { internalHeaders, vectorInternalUrl } from '../support/internal';

const MODEL = 'e5-small-q8-v1';
const SIZE = 384;

/** A unit-length vector pointing mostly along `axis`, a little along `side`. */
function unit(axis: number, side = axis, tilt = 0): number[] {
	const vector = Array<number>(SIZE).fill(0);
	vector[axis] = 1;
	vector[side] += tilt;
	const norm = Math.hypot(...vector);
	return vector.map((x) => x / norm);
}

const search = (vector: number[], limit = 3) => ({
	data: { modelID: MODEL, vector, limit },
});

test.describe('vector search', () => {
	test('requires a session', async ({ guestApi }) => {
		const response = await guestApi.post(`${API_URL}/vectors/search`, search(unit(380)));
		expect(response.status()).toBe(401);
	});

	test('refuses vectors that are not valid for the model', async ({ userApi }) => {
		const bad = [
			{ modelID: MODEL, vector: unit(380).slice(1) },
			{ modelID: MODEL, vector: unit(380).map((x) => x * 5) },
			{ modelID: 'other-model', vector: unit(380) },
			{ modelID: MODEL, vector: Array<number>(SIZE).fill(0) },
			{ modelID: MODEL, vector: unit(380), limit: 1000 },
		];

		for (const data of bad) {
			const response = await userApi.post(`${API_URL}/vectors/search`, { data });
			expect(response.status()).toBe(400);
		}
	});

	test('internal routes need the shared token', async ({ guestApi }) => {
		const url = vectorInternalUrl(crypto.randomUUID());
		const response = await guestApi.put(url, { data: { modelID: MODEL, vector: unit(380) } });
		expect(response.status()).toBe(401);
	});

	test('returns the nearest posts first and forgets deleted ones', async ({
		userApi,
		guestApi,
	}) => {
		const [near, mid, far] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
		const stored = [
			[near, unit(380)],
			[mid, unit(380, 381, 1)],
			[far, unit(382)],
		] as const;

		try {
			for (const [postID, vector] of stored) {
				const response = await guestApi.put(vectorInternalUrl(postID), {
					headers: internalHeaders,
					data: { modelID: MODEL, vector },
				});
				expect(response.status()).toBe(200);
			}

			const found = await userApi.post(`${API_URL}/vectors/search`, search(unit(380)));
			const body = await found.json();
			expect(found.status(), JSON.stringify(body)).toBe(200);
			const { candidates } = body;
			expect(candidates.map((c: { postID: string }) => c.postID)).toEqual([near, mid, far]);
			expect(candidates[0].score).toBeGreaterThan(candidates[1].score);

			await guestApi.delete(vectorInternalUrl(near), { headers: internalHeaders });
			const again = await (
				await userApi.post(`${API_URL}/vectors/search`, search(unit(380)))
			).json();
			expect(again.candidates.map((c: { postID: string }) => c.postID)).not.toContain(near);
		} finally {
			for (const [postID] of stored) {
				await guestApi.delete(vectorInternalUrl(postID), { headers: internalHeaders });
			}
		}
	});
});
