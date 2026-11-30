import { prisma as postDb } from '../../services/post-service/src/lib/prisma';
import { recordViolation } from '../../services/post-service/src/modules/penalties/penalties';
import { API_URL } from '../support/env';
import { expect, test } from '../support/fixtures';
import { leave, person, type Person } from '../support/people';
import { setRoles } from '../support/session';

// `account` lives as long as the worker: roles given to it must not leak into other tests.
test.afterEach(async ({ account }) => {
	await setRoles(account, []);
});

test.describe('violation ledger in the admin panel', () => {
	let author: Person;
	let postID: string;

	test.beforeAll(async ({ playwright }) => {
		author = await person(playwright);
		postID = (
			await (
				await author.api.post(`${API_URL}/posts`, { data: { content: 'ledger probe' } })
			).json()
		).post.postID;
	});

	test.afterAll(async () => {
		await postDb.vectorViolation.deleteMany({ where: { authorID: author.account.userID } });
		await leave(author);
	});

	test('a moderator sees who was recorded and withdraws the violation', async ({
		userPage,
		account,
	}) => {
		await setRoles(account, ['MODERATOR']);
		await recordViolation({
			authorID: author.account.userID,
			postID,
			source: 'AUDIT',
			moderatorID: account.userID,
			cosine: 0.31,
		});

		await userPage.goto('/admin');
		await userPage.getByRole('link', { name: 'Vector violations' }).click();

		const row = userPage
			.getByTestId('violation')
			.filter({ hasText: `@${author.account.userName}` });
		await expect(row).toContainText('Found by a moderator audit');
		await expect(row).toContainText('cosine 0.31');

		await row.getByRole('button', { name: 'Withdraw' }).click();

		await expect(row).toContainText('withdrawn');
		await expect(row.getByRole('button', { name: 'Withdraw' })).toHaveCount(0);
		// The server kept the row and marked it, so a reload shows the same.
		await userPage.reload();
		await expect(row).toContainText('withdrawn');
	});
});
