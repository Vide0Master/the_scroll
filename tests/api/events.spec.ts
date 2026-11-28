import crypto from 'node:crypto';
import {
	createEventPublisher,
	createSharedRateLimiter,
	EVENT_STREAMS,
	redisUrlFromEnv,
} from '@the-scroll/backend-core';
import type { APIRequestContext } from '@playwright/test';
import { API_URL } from '../support/env';
import { expect, test } from '../support/fixtures';
import { internalHeaders, vectorInternalUrl } from '../support/internal';
import { signIn } from '../support/session';
import { MODEL, unit } from '../support/vectors';

// Events between services travel over Redis Streams; these publish straight into them, the way
// post-service does, and wait for the other service to act.
const events = createEventPublisher(redisUrlFromEnv());

async function eventually<T>(read: () => Promise<T>, done: (value: T) => boolean) {
	let value = await read();

	for (let attempt = 0; attempt < 30 && !done(value); attempt++) {
		await new Promise((resolve) => setTimeout(resolve, 500));
		value = await read();
	}

	return value;
}

const unread = async (api: APIRequestContext) =>
	(await (await api.get(`${API_URL}/notifications`)).json()).unreadCount as number;

test.describe('events over Redis', () => {
	test.skip(!redisUrlFromEnv(), 'needs Redis');

	test('a queued notification reaches the person, and a bad event does not block the queue', async ({
		playwright,
		account,
		otherAccount,
	}) => {
		const other = await signIn(playwright, otherAccount);

		try {
			expect(await events.publish(EVENT_STREAMS.notifications, { nonsense: true })).toBe(
				true,
			);
			expect(
				await events.publish(EVENT_STREAMS.notifications, {
					items: [
						{
							recipientID: otherAccount.userID,
							actorID: account.userID,
							type: 'LIKE',
							postID: crypto.randomUUID(),
						},
					],
				}),
			).toBe(true);

			expect(
				await eventually(
					() => unread(other),
					(count) => count > 0,
				),
			).toBe(1);
		} finally {
			await other.dispose();
		}
	});

	test('a queued removal drops the vector pointer', async ({ userApi, guestApi }) => {
		const postID = crypto.randomUUID();
		const search = async () =>
			(
				await (
					await userApi.post(`${API_URL}/vectors/search`, {
						data: { modelID: MODEL, vector: unit(380), limit: 50 },
					})
				).json()
			).candidates.map((c: { postID: string }) => c.postID) as string[];

		try {
			await guestApi.put(vectorInternalUrl(postID), {
				headers: internalHeaders,
				data: { modelID: MODEL, vector: unit(380) },
			});
			expect(await search()).toContain(postID);

			await events.publish(EVENT_STREAMS.vectorRemoved, { postID });

			expect(await eventually(search, (ids) => !ids.includes(postID))).not.toContain(postID);
		} finally {
			await guestApi.delete(vectorInternalUrl(postID), { headers: internalHeaders });
		}
	});
});

test.describe('limits shared between instances', () => {
	test.skip(!redisUrlFromEnv(), 'needs Redis');

	test('two instances count one allowance, and a reset clears it for both', async () => {
		const name = `test-${crypto.randomUUID().slice(0, 8)}`;
		const options = { name, max: 3, windowMs: 60_000, redisUrl: redisUrlFromEnv() };
		const [a, b] = [createSharedRateLimiter(options), createSharedRateLimiter(options)];
		const key = crypto.randomUUID();

		const answers = [
			await a.allow(key),
			await b.allow(key),
			await a.allow(key),
			await b.allow(key),
		];
		expect(answers).toEqual([true, true, true, false]);

		await b.reset(key);
		expect(await a.allow(key)).toBe(true);
		await a.reset(key);
	});

	test('without Redis it still limits, in this process', async () => {
		const limiter = createSharedRateLimiter({ name: 'x', max: 1, windowMs: 60_000 });
		expect([await limiter.allow('k'), await limiter.allow('k')]).toEqual([true, false]);
	});
});
