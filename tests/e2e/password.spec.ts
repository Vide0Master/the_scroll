import { createHash, randomUUID } from 'node:crypto';
import { prisma as userDb } from '../../services/user-service/src/lib/prisma';
import { expect, test } from '../support/fixtures';

test.describe('forgot and reset password', () => {
	test('the login page leads to the form, which says the same whatever the email', async ({
		page,
	}) => {
		await page.goto('/auth/login');
		await page.getByRole('link', { name: 'Forgot your password?' }).click();
		await expect(page).toHaveURL(/\/auth\/forgot$/);

		await page
			.getByPlaceholder('Email')
			.fill(`nobody_${randomUUID().slice(0, 8)}@example.test`);
		await page.getByRole('button', { name: 'Send the link' }).click();

		await expect(page.getByText('If an account has this email')).toBeVisible();
	});

	test('a link from the email sets a new password that then logs in', async ({
		page,
		otherAccount,
	}) => {
		const token = randomUUID() + randomUUID();
		await userDb.passwordReset.create({
			data: {
				userID: otherAccount.userID,
				tokenHash: createHash('sha256').update(token).digest('hex'),
				expiresAt: new Date(Date.now() + 60_000),
			},
		});
		const password = `fresh-${randomUUID()}`;

		await page.goto(`/auth/reset?token=${token}`);
		await page.getByPlaceholder('New password').fill(password);
		await page.getByPlaceholder('Repeat password').fill(password);
		await page.getByRole('button', { name: 'Save the password' }).click();
		await expect(page.getByText('The password is changed')).toBeVisible();

		await page.goto('/auth/login');
		await page.getByPlaceholder('Username or email').fill(otherAccount.userName);
		await page.getByPlaceholder('Password', { exact: true }).fill(password);
		await page.getByRole('button', { name: 'Login' }).click();
		await expect(page).toHaveURL('/');
	});

	test('a link that is not valid says so and offers a new one', async ({ page }) => {
		await page.goto(`/auth/reset?token=${randomUUID()}${randomUUID()}`);
		await page.getByPlaceholder('New password').fill('long-enough-1');
		await page.getByPlaceholder('Repeat password').fill('long-enough-1');
		await page.getByRole('button', { name: 'Save the password' }).click();

		await expect(page.getByText('This link is invalid')).toBeVisible();
		await expect(page.getByRole('link', { name: 'Ask for a new link' })).toBeVisible();
	});
});

test.describe('change password in settings', () => {
	test('asks for the current password and then accepts the new one', async ({
		page,
		otherAccount,
	}) => {
		await page.goto('/auth/login');
		await page.getByPlaceholder('Username or email').fill(otherAccount.userName);
		await page.getByPlaceholder('Password', { exact: true }).fill(otherAccount.password);
		await page.getByRole('button', { name: 'Login' }).click();
		await expect(page).toHaveURL('/');

		await page.goto('/settings/account');
		const newPassword = `changed-${randomUUID()}`;

		await page.getByPlaceholder('Current password').first().fill('not-my-password');
		await page.getByPlaceholder('New password').fill(newPassword);
		await page.getByPlaceholder('Repeat password').fill(newPassword);
		await page.getByRole('button', { name: 'Change password' }).click();
		await expect(page.getByText('The current password is wrong')).toBeVisible();

		await page.getByPlaceholder('Current password').first().fill(otherAccount.password);
		await page.getByRole('button', { name: 'Change password' }).click();
		await expect(page.getByText('Password changed')).toBeVisible();
	});
});
