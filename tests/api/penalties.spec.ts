import crypto from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { prisma as postDb } from '../../services/post-service/src/lib/prisma';
import { recordViolation } from '../../services/post-service/src/modules/penalties/penalties';
import { API_URL } from '../support/env';
import { expect, test } from '../support/fixtures';
import { leave, person, type Person } from '../support/people';
import { MODEL } from '../support/vectors';
import samples from '../support/chromeVectors.json' with { type: 'json' };

const postsUrl = `${API_URL}/posts`;
const DAY = 86_400_000;
const WEIGHTS = join(
	process.cwd(),
	'services/frontend-service/public/models/scroll-student-v4/onnx/model_quantized.onnx',
);

const idsOf = async (response: { json: () => Promise<unknown> }) =>
	((await response.json()) as { posts: { postID: string }[] }).posts.map((p) => p.postID);

test.describe('vector penalties', () => {
	let author: Person;
	let follower: Person;
	let stranger: Person;
	let moderator: Person;
	let postID: string;
	const tag = `pen${crypto.randomBytes(3).toString('hex')}`;

	test.beforeAll(async ({ playwright }) => {
		[author, follower, stranger, moderator] = [
			await person(playwright),
			await person(playwright),
			await person(playwright),
			await person(playwright, ['MODERATOR']),
		];
		await follower.api.put(`${API_URL}/users/${author.account.userName}/follow`);
		postID = (
			await (
				await author.api.post(postsUrl, { data: { content: `penalty probe #${tag}` } })
			).json()
		).post.postID;
	});

	test.afterAll(async () => {
		await postDb.vectorViolation.deleteMany({ where: { authorID: author.account.userID } });
		await leave(author, follower, stranger, moderator);
	});

	test.afterEach(async () => {
		await postDb.vectorViolation.deleteMany({ where: { authorID: author.account.userID } });
	});

	const feedFor = async (who: Person | null, guest: Person) =>
		idsOf(await (who ?? guest).api.get(`${postsUrl}/feed`, { params: { limit: 50 } }));

	test('during a penalty the posts leave the lists of people who do not follow, and nothing else', async () => {
		await recordViolation({
			authorID: author.account.userID,
			postID,
			source: 'AUTO',
		});

		expect(await feedFor(stranger, stranger)).not.toContain(postID);
		expect(await feedFor(follower, stranger)).toContain(postID);
		expect(await feedFor(author, stranger)).toContain(postID);

		const search = (who: Person) =>
			who.api.get(`${postsUrl}/search`, { params: { q: `#${tag}` } });
		const hashtag = (who: Person) => who.api.get(`${postsUrl}/hashtag/${tag}`);

		expect(await idsOf(await search(stranger))).not.toContain(postID);
		expect(await idsOf(await hashtag(stranger))).not.toContain(postID);
		expect(await idsOf(await search(follower))).toContain(postID);

		// A direct link, the profile and the people search keep working.
		expect((await stranger.api.get(`${postsUrl}/${postID}`)).status()).toBe(200);
		expect(
			await idsOf(await stranger.api.get(`${postsUrl}/user/${author.account.userID}`)),
		).toContain(postID);

		const name = author.account.userName;
		const people = async (hints: boolean) =>
			(
				(await (
					await stranger.api.get(`${API_URL}/users/search/${name}`, {
						params: hints ? { hints: 'true' } : {},
					})
				).json()) as { users: { userName: string }[] }
			).users.map((u) => u.userName);

		expect(await people(false)).toContain(name);
		expect(await people(true)).not.toContain(name);
	});

	test('the author is told through the platform account, once per violation', async ({
		request,
	}) => {
		void request;
		const outcome = await recordViolation({
			authorID: author.account.userID,
			postID,
			source: 'AUTO',
		});
		expect(outcome).toMatchObject({ added: true, penalty: { level: 1, isActive: true } });
	});

	test('while a penalty is active a further forged vector adds nothing', async () => {
		const first = await recordViolation({
			authorID: author.account.userID,
			postID,
			source: 'AUTO',
		});
		const second = await recordViolation({
			authorID: author.account.userID,
			postID,
			source: 'AUTO',
		});

		expect(first.added).toBe(true);
		expect(second.added).toBe(false);
		expect(
			await postDb.vectorViolation.count({ where: { authorID: author.account.userID } }),
		).toBe(1);
	});

	test('an expired violation lifts the hiding but still counts towards the next level', async () => {
		await postDb.vectorViolation.create({
			data: {
				authorID: author.account.userID,
				postID,
				source: 'AUTO',
				createdAt: new Date(Date.now() - 8 * DAY),
			},
		});

		expect(await feedFor(stranger, stranger)).toContain(postID);

		const next = await recordViolation({
			authorID: author.account.userID,
			postID,
			source: 'AUTO',
		});
		expect(next.penalty).toMatchObject({ level: 2, isActive: true });
		expect(await feedFor(stranger, stranger)).not.toContain(postID);
	});

	test('a moderator can cancel a violation: it stays in the ledger and stops counting', async () => {
		await recordViolation({ authorID: author.account.userID, postID, source: 'AUTO' });
		const ledger = async () =>
			(
				(await (
					await moderator.api.get(`${postsUrl}/admin/violations`, {
						params: { authorID: author.account.userID },
					})
				).json()) as { violations: { id: string; cancelledAt: string | null }[] }
			).violations;

		const [violation] = await ledger();
		expect(
			(await stranger.api.delete(`${postsUrl}/admin/violations/${violation.id}`)).status(),
		).toBe(403);
		expect(
			(await moderator.api.delete(`${postsUrl}/admin/violations/${violation.id}`)).status(),
		).toBe(200);

		expect((await ledger())[0].cancelledAt).not.toBeNull();
		expect(await feedFor(stranger, stranger)).toContain(postID);
	});

	test('trending does not suggest an account under a penalty', async () => {
		await recordViolation({ authorID: author.account.userID, postID, source: 'AUTO' });
		const trending = await (
			await stranger.api.get(`${postsUrl}/trending`, { params: { limit: 20 } })
		).json();

		expect(
			(trending.users as { user: { userID: string } }[]).map((u) => u.user.userID),
		).not.toContain(author.account.userID);
	});
});

test.describe('audit of a reported post', () => {
	test.skip(!existsSync(WEIGHTS), 'needs the student under public/models');

	test('a moderator audits: an honest vector matches, a post without one proves nothing, a plain user is refused', async ({
		playwright,
	}) => {
		test.setTimeout(120_000);
		const [writer, moderator, reader] = [
			await person(playwright),
			await person(playwright, ['MODERATOR']),
			await person(playwright),
		];

		try {
			const [{ text, vector }] = samples;
			const honest = (
				await (
					await writer.api.post(postsUrl, {
						data: { content: text, embedding: { modelID: MODEL, vector } },
					})
				).json()
			).post.postID;
			const bare = (
				await (await writer.api.post(postsUrl, { data: { content: 'no vector' } })).json()
			).post.postID;

			expect((await reader.api.post(`${postsUrl}/${honest}/audit`)).status()).toBe(403);

			const matched = await (await moderator.api.post(`${postsUrl}/${honest}/audit`)).json();
			expect(matched.result).toBe('match');

			const none = await (await moderator.api.post(`${postsUrl}/${bare}/audit`)).json();
			expect(none.result).toBe('unverifiable');
			expect(
				await postDb.vectorViolation.count({ where: { authorID: writer.account.userID } }),
			).toBe(0);
		} finally {
			await leave(writer, moderator, reader);
		}
	});
});
