import { getConnection } from './cache/redisStore';

export interface RateLimiter {
	/** True while `key` is within its allowance; every true answer uses one up. */
	allow(key: string, now?: number): boolean;
	/** Forgets `key`, e.g. after a successful login so only failures count against the allowance. */
	reset(key: string): void;
}

/**
 * A fixed-window counter per key, kept in this process: it resets on restart and is not shared
 * between instances. Services use `createSharedRateLimiter`, which counts in Redis.
 */
export function createRateLimiter(options: { max: number; windowMs: number }): RateLimiter {
	const windows = new Map<string, { count: number; resetAt: number }>();

	return {
		allow(key, now = Date.now()) {
			// Spent windows are dropped as they are met, so the map cannot grow without bound.
			if (windows.size > 10_000) {
				for (const [name, window] of windows) {
					if (window.resetAt <= now) {
						windows.delete(name);
					}
				}
			}

			const window = windows.get(key);

			if (!window || window.resetAt <= now) {
				windows.set(key, { count: 1, resetAt: now + options.windowMs });
				return options.max >= 1;
			}

			if (window.count >= options.max) {
				return false;
			}

			window.count += 1;
			return true;
		},
		reset(key) {
			windows.delete(key);
		},
	};
}

/** Like `RateLimiter`, but the count is shared by every instance of a service. */
export interface SharedRateLimiter {
	allow(key: string): Promise<boolean>;
	reset(key: string): Promise<void>;
}

/**
 * The same fixed-window limit, counted in Redis so that three replicas of a service share one
 * allowance instead of giving each caller three. Without a Redis URL, or while Redis does not
 * answer, it counts in this process: the limit then holds per instance, which is weaker but never
 * blocks anyone by mistake.
 */
export function createSharedRateLimiter(options: {
	/** Part of the Redis key; one name per limit. */
	name: string;
	max: number;
	windowMs: number;
	redisUrl?: string;
}): SharedRateLimiter {
	const local = createRateLimiter(options);
	const redis = options.redisUrl ? getConnection(options.redisUrl) : null;
	const redisKey = (key: string) => `scroll:rl:${options.name}:${key}`;

	return {
		async allow(key) {
			if (!redis) {
				return local.allow(key);
			}

			try {
				// SET NX first, so the key always has its expiry even if the process dies before INCR.
				const results = await redis
					.multi()
					.set(redisKey(key), 0, 'PX', options.windowMs, 'NX')
					.incr(redisKey(key))
					.exec();
				const count = Number(results?.[1]?.[1]);

				return Number.isFinite(count) ? count <= options.max : local.allow(key);
			} catch {
				return local.allow(key);
			}
		},
		async reset(key) {
			local.reset(key);
			await redis?.del(redisKey(key)).catch(() => undefined);
		},
	};
}
