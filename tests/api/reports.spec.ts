import type { APIRequestContext } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { prisma as postDb } from '../../services/post-service/src/lib/prisma';
import { createAccount, deleteAccount, type TestAccount } from '../support/accounts';
import { API_URL } from '../support/env';
import { expect, test } from '../support/fixtures';
import { setRoles, signIn } from '../support/session';

const postsUrl = `${API_URL}/posts`;
const queueUrl = `${postsUrl}/admin/reports`;

async function create(api: APIRequestContext, content: string) {
	return (await (await api.post(postsUrl, { data: { content } })).json()).post as {
		postID: string;
	};
}

/** A throwaway signed-in account (its own roles, its own report allowance). */
async function person(
	playwright: Parameters<typeof signIn>[0],
	roles: Parameters<typeof setRoles>[1] = [],
) {
	const account = await createAccount();
	await setRoles(account, roles);
	return { account, api: await signIn(playwright, account) };
}

async function leave(...people: { account: TestAccount; api: APIRequestContext }[]) {
	for (const { account, api } of people) {
		await api.dispose();
		await deleteAccount(account);
	}
}

const queued = async (moderator: APIRequestContext) =>
	((await (await moderator.get(queueUrl)).json()).reports ?? []) as {
		post: { postID: string };
		count: number;
		reasons: Record<string, number>;
		notes: string[];
	}[];

test.describe('reporting a post', () => {
	test('a signed-in person reports someone else’s post, once', async ({
		playwright,
		guestApi,
	}) => {
		const author = await person(playwright);
		const reporter = await person(playwright);
		const post = await create(author.api, 'e2e reported once');

		try {
			const first = await reporter.api.post(`${postsUrl}/${post.postID}/report`, {
				data: { reason: 'spam', note: 'looks like an advert' },
			});
			const second = await reporter.api.post(`${postsUrl}/${post.postID}/report`, {
				data: { reason: 'abuse' },
			});

			expect(first.status()).toBe(200);
			expect(second.status()).toBe(200);
			expect(await postDb.report.count({ where: { postID: post.postID } })).toBe(1);

			const guest = await guestApi.post(`${postsUrl}/${post.postID}/report`, {
				data: { reason: 'spam' },
			});
			expect(guest.status()).toBe(401);
		} finally {
			await leave(author, reporter);
		}
	});

	test('refuses an own post, an unknown post, a deleted post and a bad request', async ({
		playwright,
	}) => {
		const author = await person(playwright);
		const reporter = await person(playwright);
		const post = await create(author.api, 'e2e not reportable');
		const gone = await create(author.api, 'e2e deleted before the report');
		await author.api.delete(`${postsUrl}/${gone.postID}`);

		try {
			const own = await author.api.post(`${postsUrl}/${post.postID}/report`, {
				data: { reason: 'spam' },
			});
			expect(own.status()).toBe(409);
			expect((await own.json()).errorDetails.code).toBe('ownPost');

			for (const id of [randomUUID(), gone.postID]) {
				const missing = await reporter.api.post(`${postsUrl}/${id}/report`, {
					data: { reason: 'spam' },
				});
				expect(missing.status()).toBe(404);
			}

			for (const data of [
				{},
				{ reason: 'because' },
				{ reason: 'spam', note: 'x'.repeat(501) },
			]) {
				const bad = await reporter.api.post(`${postsUrl}/${post.postID}/report`, { data });
				expect(bad.status()).toBe(400);
			}
		} finally {
			await leave(author, reporter);
		}
	});

	test('twenty reports an hour, then the answer is 429', async ({ playwright }) => {
		const author = await person(playwright);
		const reporter = await person(playwright);
		const posts = [];

		for (let i = 0; i < 21; i++) {
			posts.push(await create(author.api, `e2e report limit ${i}`));
		}

		try {
			for (const post of posts.slice(0, 20)) {
				const response = await reporter.api.post(`${postsUrl}/${post.postID}/report`, {
					data: { reason: 'spam' },
				});
				expect(response.status()).toBe(200);
			}

			const blocked = await reporter.api.post(`${postsUrl}/${posts[20].postID}/report`, {
				data: { reason: 'spam' },
			});
			expect(blocked.status()).toBe(429);
			expect((await blocked.json()).errorDetails.code).toBe('tooManyReports');
		} finally {
			await leave(author, reporter);
		}
	});
});

test.describe('the moderators’ queue', () => {
	test('lists reported posts with counts, reasons and notes, and never says who reported', async ({
		playwright,
	}) => {
		const author = await person(playwright);
		const first = await person(playwright);
		const second = await person(playwright);
		const moderator = await person(playwright, ['MODERATOR']);
		const post = await create(author.api, 'e2e in the queue');

		try {
			await first.api.post(`${postsUrl}/${post.postID}/report`, {
				data: { reason: 'spam', note: 'advert for shoes' },
			});
			await second.api.post(`${postsUrl}/${post.postID}/report`, {
				data: { reason: 'abuse' },
			});

			const response = await moderator.api.get(queueUrl);
			const entry = (await queued(moderator.api)).find(
				(item) => item.post.postID === post.postID,
			);

			expect(response.status()).toBe(200);
			expect(entry).toMatchObject({
				count: 2,
				reasons: { spam: 1, abuse: 1 },
				notes: ['advert for shoes'],
			});

			const text = JSON.stringify(await response.json());
			expect(text).not.toContain(first.account.userID);
			expect(text).not.toContain(second.account.userID);
		} finally {
			await leave(author, first, second, moderator);
		}
	});

	test('is for moderators only', async ({ playwright, guestApi }) => {
		const regular = await person(playwright);

		try {
			expect((await guestApi.get(queueUrl)).status()).toBe(401);
			expect((await regular.api.get(queueUrl)).status()).toBe(403);
			expect((await regular.api.post(`${queueUrl}/${randomUUID()}/dismiss`)).status()).toBe(
				403,
			);
		} finally {
			await leave(regular);
		}
	});

	test('dismissing keeps the post and closes the reports', async ({ playwright, guestApi }) => {
		const author = await person(playwright);
		const reporter = await person(playwright);
		const moderator = await person(playwright, ['MODERATOR']);
		const post = await create(author.api, 'e2e dismissed');

		try {
			await reporter.api.post(`${postsUrl}/${post.postID}/report`, {
				data: { reason: 'other' },
			});

			const dismissed = await moderator.api.post(`${queueUrl}/${post.postID}/dismiss`);
			expect(dismissed.status()).toBe(200);
			expect(
				(await queued(moderator.api)).some((item) => item.post.postID === post.postID),
			).toBe(false);
			expect((await guestApi.get(`${postsUrl}/${post.postID}`)).status()).toBe(200);
			expect((await moderator.api.post(`${queueUrl}/${post.postID}/dismiss`)).status()).toBe(
				404,
			);
		} finally {
			await leave(author, reporter, moderator);
		}
	});

	test('removing the post, by a moderator or by its author, closes its reports', async ({
		playwright,
	}) => {
		const author = await person(playwright);
		const reporter = await person(playwright);
		const moderator = await person(playwright, ['MODERATOR']);
		const removed = await create(author.api, 'e2e removed by a moderator');
		const deleted = await create(author.api, 'e2e deleted by its author');

		try {
			for (const post of [removed, deleted]) {
				await reporter.api.post(`${postsUrl}/${post.postID}/report`, {
					data: { reason: 'spam' },
				});
			}

			await moderator.api.delete(`${postsUrl}/${removed.postID}/moderation`);
			await author.api.delete(`${postsUrl}/${deleted.postID}`);

			const open = await postDb.report.count({
				where: { postID: { in: [removed.postID, deleted.postID] }, status: 'OPEN' },
			});
			expect(open).toBe(0);
			expect(
				await postDb.report.count({ where: { postID: removed.postID, status: 'REMOVED' } }),
			).toBe(1);
			expect(
				(await queued(moderator.api)).some((item) => item.post.postID === removed.postID),
			).toBe(false);
		} finally {
			await leave(author, reporter, moderator);
		}
	});
});
