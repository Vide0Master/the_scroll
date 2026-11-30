import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { API_URL } from '../support/env';
import { expect, test } from '../support/fixtures';
import { signIn } from '../support/session';
import { MODEL, unit } from '../support/vectors';

const reference: { text: string; vector: number[] }[] = JSON.parse(
	readFileSync(join(process.cwd(), 'tests/support/studentReference.json'), 'utf8'),
);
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
										resolve(get.result?.interests?.[0]?.vector?.[330] ?? null);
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

	test('a post the vector search picked can show its fingerprint and how close it is to an interest', async ({
		userPage,
		otherAccount,
		playwright,
		account,
	}) => {
		const text = `e2e matched ${randomUUID().slice(0, 8)}`;
		const vector = unit(350);
		const other = await signIn(playwright, otherAccount);
		const { post } = await (
			await other.post(`${API_URL}/posts`, {
				data: { content: text, embedding: { modelID: MODEL, vector } },
			})
		).json();

		try {
			await userPage.goto('/');
			// A profile with one strong interest along the same axis as the post.
			await userPage.evaluate(
				([userID, interest, modelID]) =>
					new Promise<void>((resolve) => {
						const open = indexedDB.open('scroll-interest', 1);
						open.onupgradeneeded = () => open.result.createObjectStore('profiles');
						open.onsuccess = () => {
							const put = open.result
								.transaction('profiles', 'readwrite')
								.objectStore('profiles')
								.put(
									{
										modelID,
										interests: [{ vector: interest, updatedAt: Date.now() }],
										updatedAt: Date.now(),
									},
									userID,
								);
							put.onsuccess = () => resolve();
						};
					}),
				[account.userID, vector.map((x) => x * 4), MODEL] as const,
			);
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

			const card = userPage.locator('article', { hasText: text });
			await card.locator('[data-action=match]').click();

			const panel = userPage.getByRole('dialog').getByTestId('match-panel');
			await expect(panel.getByText('Interest 1')).toBeVisible();
			await expect(panel.getByText('1.00')).toBeVisible();
			await expect(panel.getByRole('img')).toBeVisible();
		} finally {
			await other.delete(`${API_URL}/posts/${post.postID}`);
			await other.dispose();
		}
	});

	test('the interests page lists what the profile learned and keeps a name the person gives', async ({
		userPage,
		account,
	}) => {
		await userPage.goto('/');
		await userPage.evaluate(
			([userID, interest, modelID]) =>
				new Promise<void>((resolve) => {
					const open = indexedDB.open('scroll-interest', 1);
					open.onupgradeneeded = () => open.result.createObjectStore('profiles');
					open.onsuccess = () => {
						const put = open.result
							.transaction('profiles', 'readwrite')
							.objectStore('profiles')
							.put(
								{
									modelID,
									interests: [
										{
											vector: interest,
											updatedAt: Date.now(),
											tags: { cats: 3 },
										},
									],
									updatedAt: Date.now(),
								},
								userID,
							);
						put.onsuccess = () => resolve();
					};
				}),
			[account.userID, unit(360).map((x) => x * 4), MODEL] as const,
		);

		await userPage.goto('/settings/interests');
		const entry = userPage.getByTestId('interest');
		await expect(entry).toHaveCount(1);
		await expect(entry).toContainText('#cats');
		await expect(entry.getByRole('img')).toBeVisible();

		await entry.getByLabel('Your name for this interest').fill('My cats');
		await entry.getByRole('button', { name: 'Save' }).click();
		await userPage.reload();
		await expect(userPage.getByTestId('interest')).toContainText('My cats');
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
		test.skip(!REAL_MODEL, 'needs the student under public/models; run with PW_REAL_MODEL=1');

		test('the real model gives a valid unit vector in the browser', async ({ userPage }) => {
			test.setTimeout(240_000);
			const text = `e2e real model ${randomUUID().slice(0, 8)}`;
			let weightsLoaded = false;
			userPage.on('requestfinished', (request) => {
				weightsLoaded ||= request.url().includes('.onnx');
			});
			await userPage.goto('/');

			const started = Date.now();
			const sent = userPage.waitForRequest(
				(request) => request.method() === 'POST' && request.url().endsWith('/api/posts'),
				{ timeout: 200_000 },
			);
			await userPage.getByPlaceholder("What's happening?").fill(text);
			// The warm-up downloads the weights; let it finish and compile before posting.
			await expect.poll(() => weightsLoaded, { timeout: 200_000 }).toBe(true);
			await userPage.waitForTimeout(5_000);
			await userPage
				.locator('form')
				.getByRole('button', { name: 'Post', exact: true })
				.click();

			const body = (await sent).postDataJSON();
			console.log(`real model: ${Date.now() - started} ms until the post was sent`);
			expect(body.embedding?.modelID).toBe(MODEL);
			expect(body.embedding?.vector).toHaveLength(384);
			expect(Math.hypot(...body.embedding.vector)).toBeCloseTo(1, 2);
		});

		test('the runtime comes from our own origin and an older model is dropped from the cache', async ({
			userPage,
		}) => {
			test.setTimeout(240_000);
			const hosts = new Set<string>();
			userPage.on('request', (request) => hosts.add(new URL(request.url()).hostname));
			await userPage.goto('/');

			const cached = await userPage.evaluate(async () => {
				const cache = await caches.open('transformers-cache');
				await cache.put(
					'/models/scroll-student-v0/onnx/model_quantized.onnx',
					new Response('old'),
				);
				const worker = new Worker('/src/scripts/embedding/embedder.worker.ts', {
					type: 'module',
				});
				await new Promise<void>((resolve, reject) => {
					worker.onmessage = ({ data }) => (data.vector ? resolve() : reject(data.error));
					worker.postMessage({ id: 1, text: 'cache check', kind: 'passage' });
				});
				// The cleanup runs right after the load; give it a moment.
				await new Promise((resolve) => setTimeout(resolve, 500));
				worker.terminate();
				return (await cache.keys()).map((request) => new URL(request.url).pathname);
			});

			expect(cached.some((path) => path.startsWith('/models/scroll-student-v0/'))).toBe(
				false,
			);
			expect(cached.some((path) => path.includes('/models/scroll-student-v4/'))).toBe(true);
			expect([...hosts].filter((host) => host.includes('jsdelivr'))).toEqual([]);
		});

		// The ids come from the JS tokenizer, the reference from SentencePiece in Python: a different
		// token anywhere would drop the cosine well below 0.99.
		test('the browser matches the Python reference vectors in several scripts', async ({
			userPage,
		}) => {
			test.setTimeout(240_000);
			await userPage.goto('/');
			const vectors = await userPage.evaluate(
				async (texts) => {
					const worker = new Worker('/src/scripts/embedding/embedder.worker.ts', {
						type: 'module',
					});
					const embed = (text: string, id: number) =>
						new Promise<number[]>((resolve, reject) => {
							worker.onmessage = ({ data }) =>
								data.id === id
									? data.vector
										? resolve(data.vector)
										: reject(data.error)
									: undefined;
							worker.postMessage({ id, text, kind: 'passage' });
						});
					const found = [];
					for (const [i, text] of texts.entries()) {
						found.push(await embed(text, i + 1));
					}
					return found;
				},
				reference.map((r) => r.text),
			);

			vectors.forEach((vector, i) => {
				const cosine = vector.reduce((sum, x, j) => sum + x * reference[i].vector[j], 0);
				expect(cosine, reference[i].text).toBeGreaterThan(0.99);
			});
		});
	});
});
