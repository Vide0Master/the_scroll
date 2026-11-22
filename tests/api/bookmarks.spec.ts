import { API_URL } from '../support/env';
import { expect, test } from '../support/fixtures';
import { signIn } from '../support/session';

const postsUrl = `${API_URL}/posts`;

test.describe('bookmarks', () => {
	test('saving is private, idempotent, listed, and can be undone', async ({
		playwright,
		userApi,
		otherAccount,
	}) => {
		const author = await signIn(playwright, otherAccount);

		try {
			const { post } = await (
				await author.post(postsUrl, { data: { content: 'bookmark me' } })
			).json();
			const url = `${postsUrl}/${post.postID}/bookmark`;

			expect((await userApi.put(url)).status()).toBe(200);
			expect((await userApi.put(url)).status()).toBe(200);

			const list = await (await userApi.get(`${postsUrl}/bookmarks`)).json();
			expect(list.posts.map((p: { postID: string }) => p.postID)).toEqual([post.postID]);
			expect(list.posts[0].bookmarkedByMe).toBe(true);

			// The author neither sees it in a list nor on the post.
			const theirs = await (await author.get(`${postsUrl}/bookmarks`)).json();
			expect(theirs.posts).toEqual([]);
			const seen = await (await author.get(`${postsUrl}/${post.postID}`)).json();
			expect(seen.post.bookmarkedByMe).toBe(false);

			expect((await userApi.delete(url)).status()).toBe(200);
			expect((await userApi.delete(url)).status()).toBe(200);
			expect((await (await userApi.get(`${postsUrl}/bookmarks`)).json()).posts).toEqual([]);
		} finally {
			await author.dispose();
		}
	});

	test('needs a session, a real post, and a deleted post drops out', async ({
		playwright,
		guestApi,
		userApi,
		otherAccount,
	}) => {
		expect((await guestApi.get(`${postsUrl}/bookmarks`)).status()).toBe(401);
		expect((await guestApi.put(`${postsUrl}/x/bookmark`)).status()).toBe(401);
		expect((await userApi.put(`${postsUrl}/no-such-post/bookmark`)).status()).toBe(404);

		const author = await signIn(playwright, otherAccount);

		try {
			const { post } = await (
				await author.post(postsUrl, { data: { content: 'soon gone' } })
			).json();
			await userApi.put(`${postsUrl}/${post.postID}/bookmark`);
			await author.delete(`${postsUrl}/${post.postID}`);

			expect((await (await userApi.get(`${postsUrl}/bookmarks`)).json()).posts).toEqual([]);
			expect((await userApi.put(`${postsUrl}/${post.postID}/bookmark`)).status()).toBe(404);
		} finally {
			await author.dispose();
		}
	});
});
