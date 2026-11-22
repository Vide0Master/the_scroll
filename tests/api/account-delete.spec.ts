import { prisma as postDb } from '../../services/post-service/src/lib/prisma';
import { prisma as userDb } from '../../services/user-service/src/lib/prisma';
import { API_URL } from '../support/env';
import { expect, test } from '../support/fixtures';
import { signIn } from '../support/session';
import { MODEL, unit } from '../support/vectors';

const postsUrl = `${API_URL}/posts`;

test.describe('delete account', () => {
	test('needs the right password and a session', async ({
		playwright,
		guestApi,
		otherAccount,
	}) => {
		const mine = await signIn(playwright, otherAccount);

		try {
			const guest = await guestApi.delete(`${API_URL}/users/me`, { data: { password: 'x' } });
			expect(guest.status()).toBe(401);

			const noBody = await mine.delete(`${API_URL}/users/me`);
			expect(noBody.status()).toBe(400);

			const wrong = await mine.delete(`${API_URL}/users/me`, {
				data: { password: 'not-it' },
			});
			expect(wrong.status()).toBe(403);
			expect((await wrong.json()).errorDetails.code).toBe('wrongPassword');

			expect((await mine.get(`${API_URL}/users/me`)).status()).toBe(200);
			expect(await userDb.user.count({ where: { userID: otherAccount.userID } })).toBe(1);
		} finally {
			await mine.dispose();
		}
	});

	test('removes the account and what it left, but keeps the replies of others', async ({
		playwright,
		guestApi,
		userApi,
		otherAccount,
	}) => {
		const leaving = await signIn(playwright, otherAccount);
		const own = await (
			await leaving.post(postsUrl, {
				data: {
					content: 'a post of someone who is leaving',
					embedding: { modelID: MODEL, vector: unit(380) },
				},
			})
		).json();
		const reply = await (
			await userApi.post(postsUrl, {
				data: { content: 'a reply that stays', parentPostID: own.post.postID },
			})
		).json();
		const stayer = await (
			await userApi.post(postsUrl, { data: { content: 'liked by them' } })
		).json();
		await leaving.put(`${postsUrl}/${stayer.post.postID}/like`);
		await leaving.put(
			`${API_URL}/users/${(await (await userApi.get(`${API_URL}/users/me`)).json()).userData.userName}/follow`,
		);

		try {
			const deleted = await leaving.delete(`${API_URL}/users/me`, {
				data: { password: otherAccount.password },
			});
			expect(deleted.status()).toBe(200);

			// The account is gone: no login, no profile, the name and the email are free.
			const login = await guestApi.post(`${API_URL}/auth/login`, {
				data: { loginName: otherAccount.userName, password: otherAccount.password },
			});
			expect(login.status()).toBe(401);
			expect((await guestApi.get(`${API_URL}/users/${otherAccount.userName}`)).status()).toBe(
				404,
			);
			expect(await userDb.user.count({ where: { userID: otherAccount.userID } })).toBe(0);
			expect(await userDb.session.count({ where: { userID: otherAccount.userID } })).toBe(0);

			// The post is a placeholder, its reply is still there, its vector is gone, the like too.
			const thread = await (await guestApi.get(`${postsUrl}/${own.post.postID}`)).json();
			expect(thread.post).toMatchObject({ isDeleted: true, content: '', authorID: '' });
			expect((await guestApi.get(`${postsUrl}/${reply.post.postID}`)).status()).toBe(200);

			const found = await userApi.post(`${API_URL}/vectors/search`, {
				data: { modelID: MODEL, vector: unit(380), limit: 50 },
			});
			expect(
				(await found.json()).candidates.some(
					(c: { postID: string }) => c.postID === own.post.postID,
				),
			).toBe(false);
			expect(await postDb.postLike.count({ where: { userID: otherAccount.userID } })).toBe(0);
		} finally {
			await leaving.dispose();
			await userApi.delete(`${postsUrl}/${reply.post.postID}`);
			await userApi.delete(`${postsUrl}/${stayer.post.postID}`);
		}
	});

	test('the email can register again afterwards', async ({
		playwright,
		guestApi,
		otherAccount,
	}) => {
		const leaving = await signIn(playwright, otherAccount);

		try {
			await leaving.delete(`${API_URL}/users/me`, {
				data: { password: otherAccount.password },
			});

			const check = await guestApi.post(`${API_URL}/auth/check`, {
				data: { email: otherAccount.email, username: otherAccount.userName },
			});
			expect(await check.json()).toMatchObject({
				emailAvailable: true,
				usernameAvailable: true,
			});
		} finally {
			await leaving.dispose();
		}
	});
});
