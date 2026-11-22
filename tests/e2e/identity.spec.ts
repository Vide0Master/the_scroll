import { createHash, randomUUID } from 'node:crypto';
import { prisma as userDb } from '../../services/user-service/src/lib/prisma';
import { expect, test } from '../support/fixtures';

test.describe('username and email in settings', () => {
	test('renames the account, then says it can wait a month', async ({ page, otherAccount }) => {
		await page.goto('/auth/login');
		await page.getByPlaceholder('Username or email').fill(otherAccount.userName);
		await page.getByPlaceholder('Password', { exact: true }).fill(otherAccount.password);
		await page.getByRole('button', { name: 'Login' }).click();
		await expect(page).toHaveURL('/');
		await page.goto('/settings/account');

		const form = page.locator('form').filter({ has: page.getByPlaceholder('New username') });
		const newName = `e2e_${randomUUID().slice(0, 8)}`;

		await form.getByPlaceholder('New username').fill(newName);
		await form.getByPlaceholder('Current password').fill(otherAccount.password);
		await form.getByRole('button', { name: 'Save' }).click();
		await expect(form.getByText('Username changed')).toBeVisible();
		await expect(form.getByText(`@${newName}`)).toBeVisible();

		await form.getByPlaceholder('New username').fill(`e2e_${randomUUID().slice(0, 8)}`);
		await form.getByPlaceholder('Current password').fill(otherAccount.password);
		await form.getByRole('button', { name: 'Save' }).click();
		await expect(form.getByText(/once a month/).last()).toBeVisible();
		await expect(form.getByRole('alert')).toContainText('Next time');
	});

	test('the link in the email changes the address once', async ({ page, otherAccount }) => {
		const token = randomUUID() + randomUUID();
		const newEmail = `e2e_new_${randomUUID().slice(0, 8)}@example.test`;
		await userDb.emailChange.create({
			data: {
				userID: otherAccount.userID,
				newEmail,
				tokenHash: createHash('sha256').update(token).digest('hex'),
				expiresAt: new Date(Date.now() + 60_000),
			},
		});

		await page.goto(`/auth/email?token=${token}`);
		await expect(page.getByText('The email is changed.')).toBeVisible();

		await page.goto(`/auth/email?token=${token}`);
		await expect(page.getByText(/invalid, was already used/)).toBeVisible();
		expect(
			(await userDb.user.findUnique({ where: { userID: otherAccount.userID } }))?.email,
		).toBe(newEmail);
	});
});
