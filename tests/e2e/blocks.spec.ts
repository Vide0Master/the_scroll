import { API_URL } from '../support/env';
import { expect, test } from '../support/fixtures';
import { signIn } from '../support/session';

test.describe('block and mute from a profile', () => {
	test('blocking asks first, then marks the profile, and settings can lift it', async ({
		userPage,
		otherAccount,
	}) => {
		await userPage.goto(`/u/${otherAccount.userName}`);
		await expect(userPage.getByRole('button', { name: '[block]' })).toBeVisible();

		await userPage.getByRole('button', { name: '[block]' }).click();
		const dialog = userPage.getByRole('dialog');
		await expect(dialog.getByText(`Block @${otherAccount.userName}?`)).toBeVisible();
		await dialog.getByRole('button', { name: 'Block', exact: true }).click();

		await expect(userPage.getByText('You blocked this account.')).toBeVisible();
		await expect(userPage.getByRole('button', { name: '[unblock]' })).toBeVisible();
		await expect(userPage.getByRole('button', { name: 'Follow', exact: true })).toBeDisabled();

		await userPage.goto('/settings/blocked');
		await expect(userPage.getByText(`@${otherAccount.userName}`)).toBeVisible();
		await userPage.getByRole('button', { name: 'unblock' }).click();
		await expect(userPage.getByText('Nobody is blocked.')).toBeVisible();
	});

	test('muting is one click and can be undone on the same profile', async ({
		userPage,
		otherAccount,
	}) => {
		await userPage.goto(`/u/${otherAccount.userName}`);

		await userPage.getByRole('button', { name: '[mute]' }).click();
		await expect(userPage.getByRole('button', { name: '[unmute]' })).toBeVisible();

		await userPage.getByRole('button', { name: '[unmute]' }).click();
		await expect(userPage.getByRole('button', { name: '[mute]' })).toBeVisible();
	});

	test('a blocked person sees that they were blocked and cannot follow', async ({
		page,
		userApi,
		account,
		otherAccount,
		playwright,
	}) => {
		await userApi.put(`${API_URL}/users/${otherAccount.userName}/block`);
		const other = await signIn(playwright, otherAccount);

		try {
			await page.context().addCookies((await other.storageState()).cookies);
			await page.goto(`/u/${account.userName}`);

			await expect(page.getByText('This account blocked you.')).toBeVisible();
			await expect(page.getByRole('button', { name: 'Follow', exact: true })).toBeDisabled();
		} finally {
			await userApi.delete(`${API_URL}/users/${otherAccount.userName}/block`);
			await other.dispose();
		}
	});
});
