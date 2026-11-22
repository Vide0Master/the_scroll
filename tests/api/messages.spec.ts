import { API_URL } from '../support/env';
import { expect, test } from '../support/fixtures';
import { signIn } from '../support/session';

const url = (name: string) => `${API_URL}/messages/with/${name}`;

test.describe('direct messages', () => {
	test('a message reaches the other side, is unread until the thread is opened, then read', async ({
		playwright,
		userApi,
		account,
		otherAccount,
	}) => {
		const friend = await signIn(playwright, otherAccount);

		try {
			const sent = await userApi.post(url(otherAccount.userName), {
				data: { content: '  hello there  ' },
			});
			expect(sent.status()).toBe(200);
			expect((await sent.json()).message).toMatchObject({
				content: 'hello there',
				isRead: false,
			});

			const inbox = await (await friend.get(`${API_URL}/messages`)).json();
			expect(inbox.unreadCount).toBe(1);
			expect(inbox.conversations).toHaveLength(1);
			expect(inbox.conversations[0]).toMatchObject({
				unreadCount: 1,
				with: { userName: account.userName },
				lastMessage: { content: 'hello there' },
			});
			// The sender has nothing unread of their own.
			expect((await (await userApi.get(`${API_URL}/messages`)).json()).unreadCount).toBe(0);

			expect(await (await friend.post(`${url(account.userName)}/read`)).json()).toMatchObject(
				{
					unreadCount: 0,
				},
			);

			await friend.post(url(account.userName), { data: { content: 'hi back' } });
			const thread = await (await userApi.get(url(otherAccount.userName))).json();
			expect(thread.messages.map((m: { content: string }) => m.content)).toEqual([
				'hello there',
				'hi back',
			]);
			expect(thread.messages[0].isRead).toBe(true);
		} finally {
			await friend.dispose();
		}
	});

	test('refuses empty or long text, yourself, unknown people, guests, and blocked pairs', async ({
		playwright,
		userApi,
		guestApi,
		account,
		otherAccount,
	}) => {
		const target = otherAccount.userName;

		expect((await userApi.post(url(target), { data: { content: '   ' } })).status()).toBe(400);
		expect(
			(await userApi.post(url(target), { data: { content: 'x'.repeat(2001) } })).status(),
		).toBe(400);
		expect(
			(await userApi.post(url(account.userName), { data: { content: 'me' } })).status(),
		).toBe(400);
		expect(
			(await userApi.post(url('nobody-here'), { data: { content: 'hey' } })).status(),
		).toBe(404);
		expect((await guestApi.get(`${API_URL}/messages`)).status()).toBe(401);
		expect((await guestApi.post(url(target), { data: { content: 'hey' } })).status()).toBe(401);

		const friend = await signIn(playwright, otherAccount);

		try {
			await userApi.put(`${API_URL}/users/${target}/block`);
			expect((await userApi.post(url(target), { data: { content: 'hey' } })).status()).toBe(
				403,
			);
			// Blocking works both ways: the blocked person cannot write either.
			expect(
				(await friend.post(url(account.userName), { data: { content: 'hey' } })).status(),
			).toBe(403);
		} finally {
			await userApi.delete(`${API_URL}/users/${target}/block`);
			await friend.dispose();
		}
	});
});
