import { getRedisConnection } from '@the-scroll/backend-core';
import { NEW_ACCOUNT, type ReputationStore } from './reputation';

/**
 * Per-account counters in Redis. Redis being down, or a key missing, reads as a new account, the
 * strictest case, so losing the counters costs checking effort, never safety.
 */
export function createRedisReputations(url: string | undefined): ReputationStore {
	const key = (authorID: string) => `vector:reputation:${authorID}`;

	return {
		async get(authorID) {
			if (!url) {
				return NEW_ACCOUNT;
			}

			try {
				const fields = await getRedisConnection(url).hgetall(key(authorID));
				return {
					passedInARow: Number(fields.passedInARow ?? 0) || 0,
					failed: Number(fields.failed ?? 0) || 0,
				};
			} catch {
				return NEW_ACCOUNT;
			}
		},
		async set(authorID, reputation) {
			if (url) {
				await getRedisConnection(url).hset(key(authorID), { ...reputation });
			}
		},
	};
}
