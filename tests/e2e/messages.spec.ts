import { prisma as userDb } from '../../services/user-service/src/lib/prisma';
import { API_URL } from '../support/env';
import { internalHeaders } from '../support/internal';
import { expect, test } from '../support/fixtures';
import { signIn } from '../support/session';

test.describe('direct messages', () => {
	test('write from a profile; the other side sees it unread in the inbox', async ({
		userPage,
		otherAccount,
		playwright,
	}) => {
		await userPage.goto(`/u/${otherAccount.userName}`);
		await userPage.getByRole('link', { name: '[message]' }).click();

		await expect(userPage).toHaveURL(`/messages/${otherAccount.userName}`);
		await userPage.getByLabel('Write a message (Ctrl+Enter sends)').fill('e2e hello inbox');
		await userPage.getByRole('button', { name: 'Send', exact: true }).click();
		await expect(userPage.getByText('e2e hello inbox')).toBeVisible();

		const friend = await signIn(playwright, otherAccount);

		try {
			const inbox = await (await friend.get(`${API_URL}/messages`)).json();
			expect(inbox.unreadCount).toBe(1);
		} finally {
			await friend.dispose();
		}
	});

	test('a message that arrives while the thread is open shows up without reload', async ({
		userPage,
		account,
		otherAccount,
		playwright,
	}) => {
		await userPage.goto(`/messages/${otherAccount.userName}`);
		await expect(userPage.getByLabel('Write a message (Ctrl+Enter sends)')).toBeVisible();

		const friend = await signIn(playwright, otherAccount);

		try {
			await friend.post(`${API_URL}/messages/with/${account.userName}`, {
				data: { content: 'e2e live hello' },
			});
			await expect(userPage.getByText('e2e live hello')).toBeVisible();
		} finally {
			await friend.dispose();
		}
	});

	test('edit in the bubble, delivery shows on the sender, and a delete removes it for both', async ({
		userPage,
		account,
		otherAccount,
		playwright,
	}) => {
		const friend = await signIn(playwright, otherAccount);

		try {
			await userPage.goto(`/messages/${otherAccount.userName}`);
			await userPage.getByLabel('Write a message (Ctrl+Enter sends)').fill('e2e first text');
			await userPage.getByRole('button', { name: 'Send', exact: true }).click();
			await expect(userPage.getByText('e2e first text')).toBeVisible();

			// The other person's page is not open, so only opening the thread marks it delivered.
			await friend.get(`${API_URL}/messages/with/${account.userName}`);
			await expect(userPage.getByText('delivered', { exact: false })).toBeVisible();

			await userPage.getByRole('button', { name: '[edit]' }).click();
			const box = userPage.getByRole('textbox', { name: 'edit' });
			await box.fill('e2e second text');
			await userPage.getByRole('button', { name: '[save]' }).click();
			await expect(userPage.getByText('e2e second text')).toBeVisible();
			await expect(userPage.getByText('edited', { exact: false })).toBeVisible();

			const seen = await (
				await friend.get(`${API_URL}/messages/with/${account.userName}`)
			).json();
			expect(seen.messages[0]).toMatchObject({ content: 'e2e second text' });

			await userPage.getByRole('button', { name: '[delete]' }).click();
			await userPage.getByRole('button', { name: '[delete for both?]' }).click();
			await expect(userPage.getByText('e2e second text')).toHaveCount(0);

			const after = await (
				await friend.get(`${API_URL}/messages/with/${account.userName}`)
			).json();
			expect(after.messages).toEqual([]);
		} finally {
			await friend.dispose();
		}
	});

	test('a lone link to a profile is shown as a card, and text around a link is not', async ({
		userPage,
		account,
		otherAccount,
		playwright,
	}) => {
		const friend = await signIn(playwright, otherAccount);

		try {
			await friend.post(`${API_URL}/messages/with/${account.userName}`, {
				data: { content: `/u/${otherAccount.userName}` },
			});
			await friend.post(`${API_URL}/messages/with/${account.userName}`, {
				data: { content: `see /u/${otherAccount.userName} please` },
			});
			await userPage.goto(`/messages/${otherAccount.userName}`);

			await expect(userPage.getByRole('link', { name: '[open]' })).toHaveCount(1);
			await expect(
				userPage.getByText(`see /u/${otherAccount.userName} please`),
			).toBeVisible();
			await expect(
				userPage.getByText('Chats are stored without encryption', { exact: false }),
			).toBeVisible();
		} finally {
			await friend.dispose();
		}
	});

	test('the platform account is pinned in the inbox, shows a notice and has no composer', async ({
		userPage,
		account,
		request,
	}) => {
		await request.post(
			`http://localhost:${process.env.PORT_USERS_SERVICE ?? 3021}/internal/system-messages`,
			{
				headers: internalHeaders,
				data: { recipientID: account.userID, text: 'e2e platform notice' },
			},
		);

		await userPage.goto('/messages');
		await userPage
			.getByRole('link', { name: /The Scroll/ })
			.first()
			.click();

		await expect(userPage.getByText('e2e platform notice')).toBeVisible();
		await expect(userPage.getByText('You cannot reply to it', { exact: false })).toBeVisible();
		await expect(userPage.getByLabel('Write a message (Ctrl+Enter sends)')).toHaveCount(0);

		await userDb.conversation.deleteMany({
			// eslint-disable-next-line @typescript-eslint/naming-convention
			where: { OR: [{ userAID: account.userID }, { userBID: account.userID }] },
		});
	});
});
