import type { APIRequestContext } from '@playwright/test';
import { API_URL } from '../support/env';
import { expect, test } from '../support/fixtures';
import { signIn } from '../support/session';
import { MODEL, unit } from '../support/vectors';

const postsUrl = `${API_URL}/posts`;
const vectorsUrl = `${API_URL}/vectors/search`;

const topics = [
	{ tag: 'music', weight: 0.7 },
	{ tag: 'travel', weight: 0.3 },
];

async function nearest(api: APIRequestContext, axis: number) {
	const response = await api.post(vectorsUrl, {
		data: { modelID: MODEL, vector: unit(axis), limit: 50 },
	});
	// Orthogonal vectors score 0 and only fill the list; they are not "found".
	return (await response.json()).candidates
		.filter((c: { score: number }) => c.score > 0.5)
		.map((c: { postID: string }) => c.postID);
}

test.describe('post embedding and topics', () => {
	test('a post with an embedding is found by similarity and forgotten when deleted', async ({
		userApi,
	}) => {
		const created = await userApi.post(postsUrl, {
			data: {
				content: 'semantic post',
				embedding: { modelID: MODEL, vector: unit(370) },
				topics,
			},
		});
		const { post } = await created.json();

		expect(created.status()).toBe(201);
		expect(post.topics).toEqual(topics);
		expect(await nearest(userApi, 370)).toContain(post.postID);

		expect((await userApi.delete(`${postsUrl}/${post.postID}`)).status()).toBe(200);
		expect(await nearest(userApi, 370)).not.toContain(post.postID);
	});

	test('image descriptions are stored by position, validated and cleared with the post', async ({
		userApi,
	}) => {
		const urls = ['/api/media/file/alt-a.png', '/api/media/file/alt-b.png'];
		const created = await userApi.post(postsUrl, {
			data: { content: 'with alts', mediaUrls: urls, mediaAlts: ['  a beach '] },
		});
		const { post } = await created.json();

		expect(created.status()).toBe(201);
		// Trimmed, and padded to one entry per file.
		expect(post.mediaAlts).toEqual(['a beach', '']);

		const bad = ['not an array', ['a', 'b', 'c'], [1], ['x'.repeat(301)]];

		for (const mediaAlts of bad) {
			const response = await userApi.post(postsUrl, {
				data: { content: 'bad alts', mediaUrls: urls, mediaAlts },
			});
			expect(response.status()).toBe(400);
		}

		expect((await userApi.delete(`${postsUrl}/${post.postID}`)).status()).toBe(200);
		const batch = await userApi.post(`${postsUrl}/batch`, { data: { ids: [post.postID] } });
		expect((await batch.json()).posts).toEqual([]);
	});

	test('a post still works without them', async ({ userApi }) => {
		const created = await userApi.post(postsUrl, { data: { content: 'plain post' } });

		expect(created.status()).toBe(201);
		expect((await created.json()).post.topics).toEqual([]);
	});

	test('topics must be a distribution of a few distinct tags', async ({ userApi }) => {
		const bad = [
			// The "maximum for every topic" attempt.
			[
				{ tag: 'music', weight: 1 },
				{ tag: 'travel', weight: 1 },
			],
			[{ tag: 'music', weight: 0.5 }],
			[
				{ tag: 'music', weight: 0.5 },
				{ tag: 'music', weight: 0.5 },
			],
			Array.from({ length: 6 }, (_, i) => ({ tag: `t${i}`, weight: 1 / 6 })),
			[{ tag: 'Not A Slug', weight: 1 }],
			[
				{ tag: 'music', weight: -0.5 },
				{ tag: 'travel', weight: 1.5 },
			],
			[],
		];

		for (const badTopics of bad) {
			const response = await userApi.post(postsUrl, {
				data: { content: 'bad topics', topics: badTopics },
			});
			expect(response.status()).toBe(400);
			expect((await response.json()).errorDetails.code).toBe('invalidSemantics');
		}
	});

	test('an embedding that does not fit the model is refused, the post is not created', async ({
		userApi,
		account,
	}) => {
		const bad = [
			{ modelID: MODEL, vector: unit(370).map((x) => x * 9) },
			{ modelID: MODEL, vector: unit(370).slice(2) },
			{ modelID: 'unknown-model', vector: unit(370) },
		];

		for (const embedding of bad) {
			const response = await userApi.post(postsUrl, {
				data: { content: 'bad embedding', embedding },
			});
			expect(response.status()).toBe(400);
		}

		const own = await (await userApi.get(`${postsUrl}/user/${account.userID}`)).json();
		expect(own.posts.filter((p: { content: string }) => p.content === 'bad embedding')).toEqual(
			[],
		);
	});

	test("nobody can overwrite another author's pointer by editing", async ({
		userApi,
		otherAccount,
		playwright,
	}) => {
		const other = await signIn(playwright, otherAccount);
		const created = await userApi.post(postsUrl, {
			data: { content: 'mine', embedding: { modelID: MODEL, vector: unit(371) } },
		});
		const { post } = await created.json();

		try {
			const stolen = await other.patch(`${postsUrl}/${post.postID}`, {
				data: { content: 'taken', embedding: { modelID: MODEL, vector: unit(372) } },
			});
			expect(stolen.status()).toBe(404);
			expect(await nearest(userApi, 371)).toContain(post.postID);
			expect(await nearest(userApi, 372)).not.toContain(post.postID);

			const edited = await userApi.patch(`${postsUrl}/${post.postID}`, {
				data: { content: 'moved', embedding: { modelID: MODEL, vector: unit(372) } },
			});
			expect(edited.status()).toBe(200);
			expect(await nearest(userApi, 372)).toContain(post.postID);
			expect(await nearest(userApi, 371)).not.toContain(post.postID);
		} finally {
			await userApi.delete(`${postsUrl}/${post.postID}`);
			await other.dispose();
		}
	});

	test('similarity pointers turn into posts, in order, without deleted ones', async ({
		userApi,
		guestApi,
	}) => {
		const make = async (content: string, axis: number, tilt = 0) =>
			(
				await (
					await userApi.post(postsUrl, {
						data: {
							content,
							embedding: { modelID: MODEL, vector: unit(axis, axis + 1, tilt) },
						},
					})
				).json()
			).post;
		const [near, far] = [await make('near post', 360), await make('far post', 360, 1)];
		const gone = await make('gone post', 360);

		try {
			await userApi.delete(`${postsUrl}/${gone.postID}`);

			// Removing the pointer is queued in Redis, so it lands a moment after the delete returns.
			let ids = await nearest(userApi, 360);
			for (let attempt = 0; attempt < 20 && ids.includes(gone.postID); attempt++) {
				await new Promise((resolve) => setTimeout(resolve, 250));
				ids = await nearest(userApi, 360);
			}

			expect(ids.slice(0, 2)).toEqual([near.postID, far.postID]);

			const batch = await guestApi.post(`${postsUrl}/batch`, {
				data: { ids: [far.postID, gone.postID, near.postID] },
			});
			const { posts } = await batch.json();
			expect(posts.map((p: { content: string }) => p.content)).toEqual([
				'far post',
				'near post',
			]);
			expect(posts[0]).toMatchObject({ likeCount: 0, viewCount: 0, replyCount: 0 });

			for (const bad of [[], ['nope'], [near.postID, near.postID]]) {
				const refused = await guestApi.post(`${postsUrl}/batch`, { data: { ids: bad } });
				expect(refused.status()).toBe(400);
			}
		} finally {
			await userApi.delete(`${postsUrl}/${near.postID}`);
			await userApi.delete(`${postsUrl}/${far.postID}`);
		}
	});
});
