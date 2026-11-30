import { API_URL } from '../support/env';
import { expect, test } from '../support/fixtures';
import { signIn } from '../support/session';

test.describe('reposts', () => {
	test('[repost] on a card lands the post in the Reposts tab of my profile', async ({
		userPage,
		account,
		otherAccount,
		playwright,
	}) => {
		const author = await signIn(playwright, otherAccount);
		await author.post(`${API_URL}/posts`, { data: { content: 'e2e share this one' } });

		try {
			await userPage.goto(`/u/${otherAccount.userName}`);
			const card = userPage.locator('article', { hasText: 'e2e share this one' });
			await card.getByRole('button', { name: 'Repost', exact: true }).click();
			await expect(
				card.getByRole('button', { name: 'Reposted 1', exact: true }),
			).toBeVisible();

			await userPage.goto(`/u/${account.userName}`);
			await userPage.getByRole('tab', { name: 'Reposts' }).click();
			await expect(
				userPage.locator('article', { hasText: 'e2e share this one' }),
			).toBeVisible();
		} finally {
			await author.dispose();
		}
	});
});
