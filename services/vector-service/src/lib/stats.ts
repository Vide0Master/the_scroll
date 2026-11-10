import { createHash } from 'node:crypto';
import { readyRedis } from './redis';
import type { Verdict } from './integrity';

const SEEN_TTL_SECONDS = 30 * 24 * 60 * 60;
const VERDICTS_KEY = 'vector:verdicts';

/**
 * Redis-backed `isRepeat`: the first submission of a vector leaves a hash behind for 30 days, a
 * later one finds it. Without Redis nothing is a repeat, which only skips the extra check.
 */
export function createRepeatDetector(url: string | undefined) {
	return async (vector: number[]): Promise<boolean> => {
		if (!url) {
			return false;
		}

		// Rounded, so a copy that went through JSON or a float cast still hashes the same.
		const hash = createHash('sha256')
			.update(vector.map((x) => x.toFixed(5)).join(','))
			.digest('hex');
		const fresh = await (
			await readyRedis(url)
		).set(`vector:seen:${hash}`, '1', 'EX', SEEN_TTL_SECONDS, 'NX');

		return fresh === null;
	};
}

/** Counts verdicts in one Redis hash; a lost count is only a lost count. */
export function createVerdictCounter(url: string | undefined) {
	return {
		count(verdict: Verdict) {
			if (url) {
				void readyRedis(url)
					.then((redis) => redis.hincrby(VERDICTS_KEY, verdict, 1))
					.catch(() => undefined);
			}
		},
		async read(): Promise<Record<string, number>> {
			if (!url) {
				return {};
			}

			const fields = await (await readyRedis(url)).hgetall(VERDICTS_KEY);
			return Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, Number(v)]));
		},
	};
}
