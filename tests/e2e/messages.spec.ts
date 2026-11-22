import { API_URL } from '../support/env';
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
});
