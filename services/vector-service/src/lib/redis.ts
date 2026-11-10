import { getRedisConnection } from '@the-scroll/backend-core';

const READY_TIMEOUT_MS = 1_000;

/**
 * The shared connection once it can take commands. backend-core fails commands at once while the
 * socket is still opening (right after a service starts), which for the reputation would read as
 * "new account" on the first post; here a short wait is fine.
 */
export async function readyRedis(url: string) {
	const redis = getRedisConnection(url);

	if (redis.status !== 'ready') {
		await new Promise<void>((resolve, reject) => {
			const timer = setTimeout(
				() => reject(new Error('Redis is not ready')),
				READY_TIMEOUT_MS,
			);
			redis.once('ready', () => {
				clearTimeout(timer);
				resolve();
			});
		});
	}

	return redis;
}
