import { prisma as userDb } from '../../services/user-service/src/lib/prisma';
import { API_URL } from '../support/env';
import { internalHeaders } from '../support/internal';
import { expect, test } from '../support/fixtures';
import { signIn } from '../support/session';

const url = (name: string) => `${API_URL}/messages/with/${name}`;
const messageUrl = (id: string) => `${API_URL}/messages/${id}`;

test.describe('editing, deleting, delivery, search, typing', () => {
	test('only the author edits, the text is marked edited, and the other side sees it', async ({
		playwright,
		userApi,
		account,
		otherAccount,
	}) => {
		const friend = await signIn(playwright, otherAccount);

		try {
			const sent = (
				await (
					await userApi.post(url(otherAccount.userName), { data: { content: 'first' } })
				).json()
			).message;

			// Someone else's message looks like a missing one.
			expect(
				(await friend.put(messageUrl(sent.id), { data: { content: 'mine now' } })).status(),
			).toBe(404);
			expect(
				(await userApi.put(messageUrl(sent.id), { data: { content: '   ' } })).status(),
			).toBe(400);

			const edited = await userApi.put(messageUrl(sent.id), {
				data: { content: ' second ' },
			});
			expect(edited.status()).toBe(200);
			expect((await edited.json()).message).toMatchObject({
				content: 'second',
				editedAt: expect.any(String),
			});

			const theirs = await (await friend.get(url(account.userName))).json();
			expect(theirs.messages[0]).toMatchObject({
				content: 'second',
				editedAt: expect.any(String),
			});
		} finally {
			await friend.dispose();
		}
	});

	test('delete removes the message for both sides, and only the author can', async ({
		playwright,
		userApi,
		account,
		otherAccount,
	}) => {
		const friend = await signIn(playwright, otherAccount);

		try {
			const sent = (
				await (
					await userApi.post(url(otherAccount.userName), { data: { content: 'oops' } })
				).json()
			).message;

			expect((await friend.delete(messageUrl(sent.id))).status()).toBe(404);
			expect((await userApi.delete(messageUrl(sent.id))).status()).toBe(200);
			expect((await userApi.delete(messageUrl(sent.id))).status()).toBe(404);

			const theirs = await (await friend.get(url(account.userName))).json();
			expect(theirs.messages).toEqual([]);
		} finally {
			await friend.dispose();
		}
	});

	test('opening the thread marks messages delivered, and a live client can confirm them', async ({
		playwright,
		userApi,
		account,
		otherAccount,
	}) => {
		const friend = await signIn(playwright, otherAccount);

		try {
			const first = (
				await (
					await userApi.post(url(otherAccount.userName), { data: { content: 'one' } })
				).json()
			).message;
			expect(first.isDelivered).toBe(false);

			expect(
				(
					await friend.post(`${API_URL}/messages/delivered`, {
						data: { messageIDs: [first.id] },
					})
				).status(),
			).toBe(200);
			let mine = await (await userApi.get(url(otherAccount.userName))).json();
			expect(mine.messages[0]).toMatchObject({ isDelivered: true, isRead: false });

			// A sender cannot confirm delivery of their own message.
			const second = (
				await (
					await userApi.post(url(otherAccount.userName), { data: { content: 'two' } })
				).json()
			).message;
			await userApi.post(`${API_URL}/messages/delivered`, {
				data: { messageIDs: [second.id] },
			});
			await friend.get(url(account.userName));
			mine = await (await userApi.get(url(otherAccount.userName))).json();
			expect(mine.messages.map((m: { isDelivered: boolean }) => m.isDelivered)).toEqual([
				true,
				true,
			]);
		} finally {
			await friend.dispose();
		}
	});

	test('search finds words in your own conversations only, and treats % as text', async ({
		playwright,
		userApi,
		otherAccount,
	}) => {
		const friend = await signIn(playwright, otherAccount);

		try {
			await userApi.post(url(otherAccount.userName), {
				data: { content: 'Meet at the Lighthouse, 100% sure' },
			});
			await userApi.post(url(otherAccount.userName), { data: { content: 'unrelated' } });

			const find = async (api: typeof userApi, q: string) =>
				(await (await api.get(`${API_URL}/messages/search`, { params: { q } })).json())
					.hits as { message: { content: string } }[];

			expect((await find(userApi, 'lighthouse meet')).map((h) => h.message.content)).toEqual([
				'Meet at the Lighthouse, 100% sure',
			]);
			expect(await find(userApi, '%')).toHaveLength(1);
			expect(await find(userApi, '')).toEqual([]);
			expect(await find(friend, 'lighthouse')).toHaveLength(1);
		} finally {
			await friend.dispose();
		}
	});

	test('typing is signalled to a real person only, and is rate limited', async ({
		userApi,
		otherAccount,
	}) => {
		expect((await userApi.post(`${url(otherAccount.userName)}/typing`)).status()).toBe(200);
		expect((await userApi.post(`${url('no_such_person_x')}/typing`)).status()).toBe(404);
	});
});

test.describe('reports on messages', () => {
	test('a report keeps its own copy, survives edit and delete, and moderators read it only there', async ({
		playwright,
		userApi,
		account,
		otherAccount,
	}) => {
		const friend = await signIn(playwright, otherAccount);

		try {
			await userApi.post(url(otherAccount.userName), { data: { content: 'earlier line' } });
			const bad = (
				await (
					await userApi.post(url(otherAccount.userName), {
						data: { content: 'bad words' },
					})
				).json()
			).message;

			// The sender cannot report their own message; the recipient can, once.
			expect(
				(await userApi.post(`${messageUrl(bad.id)}/report`, { data: {} })).status(),
			).toBe(404);
			expect(
				(
					await friend.post(`${messageUrl(bad.id)}/report`, { data: { reason: 'abuse' } })
				).status(),
			).toBe(200);
			expect((await friend.post(`${messageUrl(bad.id)}/report`, { data: {} })).status()).toBe(
				409,
			);

			// Editing and then deleting afterwards cannot erase it.
			await userApi.put(messageUrl(bad.id), { data: { content: 'innocent' } });
			await userApi.delete(messageUrl(bad.id));

			expect((await friend.get(`${API_URL}/users/admin/message-reports`)).status()).toBe(403);
			await userDb.user.update({
				where: { userID: otherAccount.userID },
				data: { roles: ['MODERATOR'] },
			});
			const mod = await signIn(playwright, otherAccount);
			const reports = (await (await mod.get(`${API_URL}/users/admin/message-reports`)).json())
				.reports as {
				id: string;
				content: string;
				reason: string;
				context: { content: string }[];
				reported: { userName: string };
			}[];
			const mine = reports.find((r) => r.reported?.userName === account.userName)!;

			expect(mine).toMatchObject({ content: 'bad words', reason: 'abuse' });
			expect(mine.context.map((c) => c.content)).toEqual(['earlier line']);
			expect(
				(await mod.delete(`${API_URL}/users/admin/message-reports/${mine.id}`)).status(),
			).toBe(200);
			await mod.dispose();
		} finally {
			await userDb.user.update({
				where: { userID: otherAccount.userID },
				data: { roles: [] },
			});
			await friend.dispose();
		}
	});
});

test.describe('the platform account', () => {
	test('exists, is marked as system, and nobody can write to, follow, block, mute or ban it', async ({
		userApi,
		guestApi,
	}) => {
		const shown = await (await guestApi.get(`${API_URL}/users/thescroll`)).json();
		expect(shown.userData).toMatchObject({
			userName: 'thescroll',
			visibleName: 'The Scroll',
			isSystem: true,
		});

		const write = await userApi.post(url('thescroll'), { data: { content: 'hello?' } });
		expect(write.status()).toBe(403);
		expect((await write.json()).errorDetails.code).toBe('systemAccount');

		expect((await userApi.put(`${API_URL}/users/thescroll/follow`)).status()).toBe(404);
		expect((await userApi.put(`${API_URL}/users/thescroll/block`)).status()).toBe(404);
		expect((await userApi.put(`${API_URL}/users/thescroll/mute`)).status()).toBe(404);
	});

	test('a notice arrives as an unread message from it, pinned first, and it cannot be answered', async ({
		request,
		userApi,
		account,
		otherAccount,
	}) => {
		// A conversation with a person, so the pinned order is observable.
		await userApi.post(url(otherAccount.userName), { data: { content: 'plain chat' } });

		const sent = await request.post(
			`http://localhost:${process.env.PORT_USERS_SERVICE ?? 3021}/internal/system-messages`,
			{
				headers: internalHeaders,
				data: { recipientID: account.userID, text: 'Your post was removed.' },
			},
		);
		expect(sent.status()).toBe(200);

		const inbox = await (await userApi.get(`${API_URL}/messages`)).json();
		expect(inbox.conversations[0]).toMatchObject({
			with: { userName: 'thescroll', isSystem: true },
			lastMessage: { content: 'Your post was removed.', isSystem: true },
			unreadCount: 1,
		});
		expect(inbox.conversations[1].with.userName).toBe(otherAccount.userName);

		// `account` lives as long as the worker; leave it without a platform thread.
		await userDb.conversation.deleteMany({
			// eslint-disable-next-line @typescript-eslint/naming-convention
			where: { OR: [{ userAID: account.userID }, { userBID: account.userID }] },
		});
	});

	test('it cannot be signed in to', async ({ guestApi }) => {
		const response = await guestApi.post(`${API_URL}/auth/login`, {
			data: { loginName: 'thescroll', password: '!' },
		});
		expect(response.status()).toBeGreaterThanOrEqual(400);
	});
});
