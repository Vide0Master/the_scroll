export interface RateLimiter {
	/** True while `key` is within its allowance; every true answer uses one up. */
	allow(key: string, now?: number): boolean;
	/** Forgets `key`, e.g. after a successful login so only failures count against the allowance. */
	reset(key: string): void;
}

/**
 * A fixed-window counter per key, kept in this process: it resets on restart and is not shared
 * between instances (shortcut: one instance, move the counters to Redis when there are several).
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
