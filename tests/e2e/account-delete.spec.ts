import { API_URL } from '../support/env';
import { expect, test } from '../support/fixtures';

test.describe('delete account in settings', () => {
	test('asks for the password, then removes the account and signs out', async ({
		page,
		otherAccount,
		guestApi,
	}) => {
		await page.goto('/auth/login');
		await page.getByPlaceholder('Username or email').fill(otherAccount.userName);
		await page.getByPlaceholder('Password', { exact: true }).fill(otherAccount.password);
		await page.getByRole('button', { name: 'Login' }).click();
		await expect(page).toHaveURL('/');

		await page.goto('/settings/account');
		await page.getByRole('button', { name: 'Delete my account' }).click();

		const dialog = page.getByRole('dialog');
		await dialog.getByPlaceholder('Current password').fill('wrong-password');
		await dialog.getByRole('button', { name: 'Delete forever' }).click();
		await expect(dialog.getByText('The current password is wrong')).toBeVisible();

		await dialog.getByPlaceholder('Current password').fill(otherAccount.password);
		await dialog.getByRole('button', { name: 'Delete forever' }).click();

		await expect(page).toHaveURL('/');
		await expect(page.getByRole('button', { name: 'Log in' })).toBeVisible();
		const login = await guestApi.post(`${API_URL}/auth/login`, {
			data: { loginName: otherAccount.userName, password: otherAccount.password },
		});
		expect(login.status()).toBe(401);
	});
});
