import { API_URL } from '../support/env';
import { expect, test } from '../support/fixtures';
import { signIn } from '../support/session';

test.describe('bookmarks', () => {
	test('[save] puts a post on the Bookmarks page, [saved] takes it off', async ({
		userPage,
		otherAccount,
		playwright,
	}) => {
		const author = await signIn(playwright, otherAccount);
		await author.post(`${API_URL}/posts`, { data: { content: 'e2e keep this one' } });

		try {
			await userPage.goto(`/u/${otherAccount.userName}`);
			const card = userPage.locator('article', { hasText: 'e2e keep this one' });
			await card.getByRole('button', { name: 'Save', exact: true }).click();
			await expect(card.getByRole('button', { name: 'Saved', exact: true })).toBeVisible();

			await userPage.goto('/bookmarks');
			const saved = userPage.locator('article', { hasText: 'e2e keep this one' });
			await expect(saved).toBeVisible();

			await saved.getByRole('button', { name: 'Saved', exact: true }).click();
			await userPage.reload();
			await expect(userPage.getByText('Nothing saved yet')).toBeVisible();
		} finally {
			await author.dispose();
		}
	});
});
