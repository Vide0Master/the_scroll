import type { APIRequestContext } from '@playwright/test';
import { API_URL } from '../support/env';
import { expect, test } from '../support/fixtures';
import { leave, person } from '../support/people';

const postsUrl = `${API_URL}/posts`;
const usersUrl = `${API_URL}/users`;

async function create(api: APIRequestContext, content: string, parentPostID?: string) {
	const response = await api.post(postsUrl, { data: { content, parentPostID } });
	return (await response.json()).post as { postID: string };
}

const feedIDs = async (api: APIRequestContext) =>
	(
		(await (await api.get(`${postsUrl}/feed?limit=100`)).json()).posts as { postID: string }[]
	).map((post) => post.postID);

const notificationTypes = async (api: APIRequestContext) =>
	(
		(await (await api.get(`${API_URL}/notifications`)).json()).notifications as {
			type: string;
		}[]
	).map((item) => item.type);

test.describe('blocking', () => {
	test('drops following both ways and refuses new follows, whoever blocked', async ({
		playwright,
	}) => {
		const a = await person(playwright);
		const b = await person(playwright);

		try {
			await a.api.put(`${usersUrl}/${b.account.userName}/follow`);
			await b.api.put(`${usersUrl}/${a.account.userName}/follow`);

			expect((await a.api.put(`${usersUrl}/${b.account.userName}/block`)).status()).toBe(200);

			const stats = async (api: APIRequestContext, name: string) =>
				(await (await api.get(`${usersUrl}/${name}/follow-stats`)).json()).stats;
			expect(await stats(a.api, b.account.userName)).toMatchObject({
				isFollowing: false,
				isBlockedByMe: true,
				hasBlockedMe: false,
			});
			expect(await stats(b.api, a.account.userName)).toMatchObject({
				isFollowing: false,
				isBlockedByMe: false,
				hasBlockedMe: true,
			});

			for (const [who, target] of [
				[a, b],
				[b, a],
			] as const) {
				const refused = await who.api.put(`${usersUrl}/${target.account.userName}/follow`);
				expect(refused.status()).toBe(403);
				expect((await refused.json()).errorDetails.code).toBe('blocked');
			}

			await a.api.delete(`${usersUrl}/${b.account.userName}/block`);
			expect((await a.api.put(`${usersUrl}/${b.account.userName}/follow`)).status()).toBe(
				200,
			);
		} finally {
			await leave(a, b);
		}
	});

	test('hides each side’s posts from the other’s feed, until it is undone', async ({
		playwright,
	}) => {
		const a = await person(playwright);
		const b = await person(playwright);
		const bystander = await person(playwright);
		const mine = await create(a.api, 'e2e block mine');
		const theirs = await create(b.api, 'e2e block theirs');

		try {
			expect(await feedIDs(a.api)).toContain(theirs.postID);

			await a.api.put(`${usersUrl}/${b.account.userName}/block`);

			expect(await feedIDs(a.api)).not.toContain(theirs.postID);
			expect(await feedIDs(a.api)).toContain(mine.postID);
			expect(await feedIDs(b.api)).not.toContain(mine.postID);
			expect(await feedIDs(bystander.api)).toEqual(
				expect.arrayContaining([mine.postID, theirs.postID]),
			);

			await a.api.delete(`${usersUrl}/${b.account.userName}/block`);
			expect(await feedIDs(a.api)).toContain(theirs.postID);
			expect(await feedIDs(b.api)).toContain(mine.postID);
		} finally {
			await leave(a, b, bystander);
		}
	});

	test('no replies across a block, and nothing from the blocked reaches notifications', async ({
		playwright,
	}) => {
		const a = await person(playwright);
		const b = await person(playwright);
		const mine = await create(a.api, 'e2e block thread');
		const theirs = await create(b.api, 'e2e block their thread');

		try {
			await a.api.put(`${usersUrl}/${b.account.userName}/block`);

			for (const [who, parent] of [
				[b, mine],
				[a, theirs],
			] as const) {
				const reply = await who.api.post(postsUrl, {
					data: { content: 'e2e reply across a block', parentPostID: parent.postID },
				});
				expect(reply.status()).toBe(403);
				expect((await reply.json()).errorDetails.code).toBe('blocked');
			}

			await b.api.put(`${postsUrl}/${mine.postID}/like`);
			expect(await notificationTypes(a.api)).not.toContain('LIKE');

			await a.api.delete(`${usersUrl}/${b.account.userName}/block`);
			await b.api.delete(`${postsUrl}/${mine.postID}/like`);
			const reply = await b.api.post(postsUrl, {
				data: { content: 'e2e reply after unblocking', parentPostID: mine.postID },
			});
			expect(reply.status()).toBe(201);
		} finally {
			await leave(a, b);
		}
	});

	test('cannot block yourself or somebody who does not exist', async ({ playwright }) => {
		const a = await person(playwright);

		try {
			const self = await a.api.put(`${usersUrl}/${a.account.userName}/block`);
			expect(self.status()).toBe(400);
			expect((await a.api.put(`${usersUrl}/nobody_here_e2e/block`)).status()).toBe(404);
			expect((await a.api.put(`${usersUrl}/${a.account.userName}/mute`)).status()).toBe(400);
		} finally {
			await leave(a);
		}
	});
});

test.describe('muting', () => {
	test('hides one way only, and the muted person can still reply and follow', async ({
		playwright,
	}) => {
		const a = await person(playwright);
		const b = await person(playwright);
		const mine = await create(a.api, 'e2e mute mine');
		const theirs = await create(b.api, 'e2e mute theirs');

		try {
			await a.api.put(`${usersUrl}/${b.account.userName}/mute`);

			expect(await feedIDs(a.api)).not.toContain(theirs.postID);
			expect(await feedIDs(b.api)).toContain(mine.postID);

			expect((await b.api.put(`${usersUrl}/${a.account.userName}/follow`)).status()).toBe(
				200,
			);
			const reply = await b.api.post(postsUrl, {
				data: { content: 'e2e reply to someone who muted me', parentPostID: mine.postID },
			});
			expect(reply.status()).toBe(201);

			// Neither the follow nor the reply tells the muter anything.
			expect(await notificationTypes(a.api)).toEqual([]);

			await a.api.delete(`${usersUrl}/${b.account.userName}/mute`);
			expect(await feedIDs(a.api)).toContain(theirs.postID);
		} finally {
			await leave(a, b);
		}
	});

	test('the lists in settings show who is blocked and who is muted', async ({ playwright }) => {
		const a = await person(playwright);
		const blocked = await person(playwright);
		const muted = await person(playwright);

		try {
			await a.api.put(`${usersUrl}/${blocked.account.userName}/block`);
			await a.api.put(`${usersUrl}/${muted.account.userName}/mute`);

			const lists = await (await a.api.get(`${usersUrl}/me/blocks`)).json();
			expect(lists.blocked.map((p: { userName: string }) => p.userName)).toEqual([
				blocked.account.userName,
			]);
			expect(lists.muted.map((p: { userName: string }) => p.userName)).toEqual([
				muted.account.userName,
			]);
		} finally {
			await leave(a, blocked, muted);
		}
	});
});
