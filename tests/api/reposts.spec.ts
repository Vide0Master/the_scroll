import { API_URL } from '../support/env';
import { expect, test } from '../support/fixtures';
import { signIn } from '../support/session';

const postsUrl = `${API_URL}/posts`;

test.describe('reposts', () => {
	test('a repost counts once, shows on the profile, tells the author, and can be taken back', async ({
		playwright,
		userApi,
		account,
		otherAccount,
		guestApi,
	}) => {
		const author = await signIn(playwright, otherAccount);

		try {
			const { post } = await (
				await author.post(postsUrl, { data: { content: 'worth sharing' } })
			).json();
			const url = `${postsUrl}/${post.postID}/repost`;

			expect(await (await userApi.put(url)).json()).toMatchObject({ repostCount: 1 });
			expect(await (await userApi.put(url)).json()).toMatchObject({ repostCount: 1 });

			const seen = (await (await userApi.get(`${postsUrl}/${post.postID}`)).json()).post;
			expect(seen).toMatchObject({ repostCount: 1, repostedByMe: true });

			const list = await (await guestApi.get(`${postsUrl}/reposts/${account.userID}`)).json();
			expect(list.posts.map((p: { postID: string }) => p.postID)).toEqual([post.postID]);

			// One notification, even though the repost was asked for twice.
			const notes = await (await author.get(`${API_URL}/notifications`)).json();
			const reposts = notes.notifications.filter(
				(n: { type: string }) => n.type === 'REPOST',
			);
			expect(reposts).toHaveLength(1);

			expect(await (await userApi.delete(url)).json()).toMatchObject({ repostCount: 0 });
			const empty = await (
				await guestApi.get(`${postsUrl}/reposts/${account.userID}`)
			).json();
			expect(empty.posts).toEqual([]);
		} finally {
			await author.dispose();
		}
	});

	test('refuses an own post, an unknown post and a guest', async ({ userApi, guestApi }) => {
		const { post } = await (await userApi.post(postsUrl, { data: { content: 'mine' } })).json();

		const own = await userApi.put(`${postsUrl}/${post.postID}/repost`);
		expect(own.status()).toBe(400);
		expect((await userApi.put(`${postsUrl}/no-such-post/repost`)).status()).toBe(404);
		expect((await guestApi.put(`${postsUrl}/${post.postID}/repost`)).status()).toBe(401);
	});
});
