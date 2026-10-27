import { API_URL } from '../support/env';
import { expect, test } from '../support/fixtures';
import { png, removeUploaded } from '../support/media';
import { createAccount, deleteAccount } from '../support/accounts';
import { signIn } from '../support/session';
import { MODEL, unit } from '../support/vectors';

const postsUrl = `${API_URL}/posts`;
const searchUrl = `${API_URL}/vectors/search`;

test.describe('limits on vectors', () => {
	test('a vector of no text is refused', async ({ userApi }) => {
		const upload = await userApi.post(`${API_URL}/media/upload`, {
			multipart: { file: { name: 'a.png', mimeType: 'image/png', buffer: png } },
		});
		const { file } = await upload.json();

		try {
			const response = await userApi.post(postsUrl, {
				data: {
					content: '',
					mediaUrls: [file.url],
					embedding: { modelID: MODEL, vector: unit(320) },
				},
			});

			expect(response.status()).toBe(400);
			expect((await response.json()).errorDetails.code).toBe('invalidSemantics');
		} finally {
			await removeUploaded([file.url]);
		}
	});

	test('past the hourly allowance a post is kept but gets no pointer', async ({ playwright }) => {
		// A throwaway account: the allowance used up here must not starve the other tests.
		const account = await createAccount();
		const api = await signIn(playwright, account);
		const vector = unit(321);
		const ids: string[] = [];

		try {
			for (let i = 0; i < 31; i++) {
				const created = await api.post(postsUrl, {
					data: { content: `limit post ${i}`, embedding: { modelID: MODEL, vector } },
				});
				expect(created.status()).toBe(201);
				ids.push((await created.json()).post.postID);
			}

			const found = await api.post(searchUrl, {
				data: { modelID: MODEL, vector, limit: 50 },
			});
			const near = (await found.json()).candidates
				.filter((c: { score: number }) => c.score > 0.99)
				.map((c: { postID: string }) => c.postID);

			expect(near.sort()).toEqual(ids.slice(0, 30).sort());
		} finally {
			for (const id of ids) {
				await api.delete(`${postsUrl}/${id}`);
			}
			await api.dispose();
			await deleteAccount(account);
		}
	});

	test('searches are limited per person', async ({ guestApi, playwright }) => {
		const account = await createAccount();
		const searcher = await signIn(playwright, account);
		const data = { modelID: MODEL, vector: unit(322), limit: 1 };
		let allowed = 0;
		let refused = 0;

		for (let i = 0; i < 62; i++) {
			const response = await searcher.post(searchUrl, { data });
			allowed += response.status() === 200 ? 1 : 0;
			refused += response.status() === 429 ? 1 : 0;
		}

		// The account may have searched earlier in this minute, so only the totals are fixed.
		expect(allowed).toBeLessThanOrEqual(60);
		expect(refused).toBeGreaterThanOrEqual(2);
		expect((await guestApi.post(searchUrl, { data })).status()).toBe(401);
		await searcher.dispose();
		await deleteAccount(account);
	});
});
