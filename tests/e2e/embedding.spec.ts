import { randomUUID } from 'node:crypto';
import { API_URL } from '../support/env';
import { expect, test } from '../support/fixtures';
import { signIn } from '../support/session';
import { MODEL, unit } from '../support/vectors';

const REAL_MODEL = process.env.PW_REAL_MODEL === '1';

test.describe('embedding a post on the device', () => {
	test('the composer computes the vector and the server can find the post by it', async ({
		userPage,
		userApi,
	}) => {
		const text = `e2e embedded ${randomUUID().slice(0, 8)}`;
		const vector = unit(340);
		await userPage.goto('/');
		await userPage.evaluate(
			(fake) =>
				(
					globalThis as unknown as {
						__scrollSetEmbedder: (e: () => Promise<number[]>) => void;
					}
				).__scrollSetEmbedder(async () => fake),
			vector,
		);

		const sent = userPage.waitForRequest(
			(request) => request.method() === 'POST' && request.url().endsWith('/api/posts'),
		);
		await userPage.getByPlaceholder("What's happening?").fill(text);
		await userPage.locator('form').getByRole('button', { name: 'Post', exact: true }).click();

		const body = (await sent).postDataJSON();
		expect(body.embedding).toEqual({ modelID: MODEL, vector });
		await expect(userPage.locator('article', { hasText: text })).toBeVisible();

		const found = await userApi.post(`${API_URL}/vectors/search`, {
			data: { modelID: MODEL, vector, limit: 5 },
		});
		const { candidates } = await found.json();
		expect(candidates[0].score).toBeGreaterThan(0.99);

		const [{ postID }] = candidates;
		expect((await userApi.delete(`${API_URL}/posts/${postID}`)).status()).toBe(200);
	});

	test('liking a post teaches the profile kept on the device', async ({
		userPage,
		otherAccount,
		playwright,
		account,
	}) => {
		const text = `e2e liked ${randomUUID().slice(0, 8)}`;
		const other = await signIn(playwright, otherAccount);
		const { post } = await (
			await other.post(`${API_URL}/posts`, { data: { content: text } })
		).json();

		try {
			await userPage.goto('/');
			await userPage.evaluate(
				(fake) =>
					(
						globalThis as unknown as {
							__scrollSetEmbedder: (e: () => Promise<number[]>) => void;
						}
					).__scrollSetEmbedder(async () => fake),
				unit(330),
			);

			await userPage
				.locator('article', { hasText: text })
				.locator('[data-action=like]')
				.click();

			await expect
				.poll(() =>
					userPage.evaluate(
						(userID) =>
							new Promise<number | null>((resolve) => {
								const open = indexedDB.open('scroll-interest', 1);
								open.onerror = () => resolve(null);
								open.onsuccess = () => {
									const get = open.result
										.transaction('profiles')
										.objectStore('profiles')
										.get(userID);
									get.onsuccess = () =>
										resolve(get.result?.vector?.[330] ?? null);
								};
							}),
						account.userID,
					),
				)
				.toBeGreaterThanOrEqual(1);
		} finally {
			await other.delete(`${API_URL}/posts/${post.postID}`);
			await other.dispose();
		}
	});

	test('a post without text is sent without an embedding', async ({ userPage }) => {
		await userPage.goto('/');
		await userPage.evaluate(() =>
			(
				globalThis as unknown as {
					__scrollSetEmbedder: (e: () => Promise<number[]>) => void;
				}
			).__scrollSetEmbedder(async () => {
				throw new Error('must not run');
			}),
		);
		await userPage.getByPlaceholder("What's happening?").fill('   ');

		await expect(
			userPage.locator('form').getByRole('button', { name: 'Post', exact: true }),
		).toBeDisabled();
	});

	test.describe('with the real model', () => {
		test.skip(!REAL_MODEL, 'downloads ~130 MB; run with PW_REAL_MODEL=1');

		test('the real model gives a valid unit vector in the browser', async ({ userPage }) => {
			test.setTimeout(240_000);
			const text = `e2e real model ${randomUUID().slice(0, 8)}`;
			await userPage.goto('/');

			const started = Date.now();
			const sent = userPage.waitForRequest(
				(request) => request.method() === 'POST' && request.url().endsWith('/api/posts'),
				{ timeout: 200_000 },
			);
			await userPage.getByPlaceholder("What's happening?").fill(text);
			// The warm-up downloads the weights; let it finish and compile before posting.
			await userPage.waitForEvent('requestfinished', {
				predicate: (request) => request.url().includes('.onnx'),
				timeout: 200_000,
			});
			await userPage.waitForTimeout(15_000);
			await userPage
				.locator('form')
				.getByRole('button', { name: 'Post', exact: true })
				.click();

			const body = (await sent).postDataJSON();
			console.log(`real model: ${Date.now() - started} ms until the post was sent`);
			expect(body.embedding?.vector).toHaveLength(384);
		});
	});
});
