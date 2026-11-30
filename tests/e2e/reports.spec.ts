import { createAccount, deleteAccount } from '../support/accounts';
import { API_URL } from '../support/env';
import { expect, test } from '../support/fixtures';
import { setRoles, signIn } from '../support/session';
import { chooseFromPostMenu, openPostMenu } from '../support/postMenu';

// `account` lives as long as the worker: roles given to it must not leak into other tests.
test.afterEach(async ({ account }) => {
	await setRoles(account, []);
});

test.describe('reports', () => {
	test('a person reports a post from its card', async ({
		userPage,
		otherAccount,
		playwright,
	}) => {
		const author = await signIn(playwright, otherAccount);
		await author.post(`${API_URL}/posts`, { data: { content: 'e2e post to report' } });

		try {
			await userPage.goto(`/u/${otherAccount.userName}`);
			const card = userPage.locator('article', { hasText: 'e2e post to report' });

			await chooseFromPostMenu(card, 'report');
			const dialog = userPage.getByRole('dialog');
			await expect(dialog.getByRole('button', { name: 'Send report' })).toBeDisabled();

			await dialog.getByLabel('Spam or advertising').check();
			await dialog.getByPlaceholder(/Anything the moderators/).fill('selling things');
			await dialog.getByRole('button', { name: 'Send report' }).click();

			await expect(userPage.getByText('Report sent')).toBeVisible();
		} finally {
			await author.dispose();
		}
	});

	test('the author of a post has no report button on it', async ({ userPage, userApi }) => {
		await userApi.post(`${API_URL}/posts`, { data: { content: 'e2e my own post' } });
		await userPage.goto('/');

		const card = userPage.locator('article', { hasText: 'e2e my own post' }).first();
		await expect(card).toBeVisible();
		await openPostMenu(card);
		await expect(card.getByRole('menuitem', { name: 'report' })).toHaveCount(0);
	});

	test('a moderator sees the report in the admin panel and closes it', async ({
		userPage,
		account,
		otherAccount,
		playwright,
	}) => {
		const author = await signIn(playwright, otherAccount);
		const post = (
			await (
				await author.post(`${API_URL}/posts`, { data: { content: 'e2e queued post' } })
			).json()
		).post;
		await setRoles(account, ['MODERATOR']);

		try {
			const witness = await createAccount();
			const reporter = await signIn(playwright, witness);
			await reporter.post(`${API_URL}/posts/${post.postID}/report`, {
				data: { reason: 'abuse' },
			});
			await reporter.dispose();
			await deleteAccount(witness);

			await userPage.goto('/admin/reports');
			const entry = userPage.locator('div.border-b', { hasText: 'e2e queued post' });
			await expect(entry.getByText('1 reports')).toBeVisible();

			await entry.getByRole('button', { name: 'Keep the post, close reports' }).click();
			await expect(userPage.getByText('e2e queued post')).toHaveCount(0);
		} finally {
			await author.dispose();
		}
	});
});
