import { expect, test } from '@playwright/test';
import { createRateLimiter } from '../../../packages/backend-core/src/rateLimit';

test.describe('createRateLimiter', () => {
	test('allows up to max per window, then refuses', () => {
		const limiter = createRateLimiter({ max: 2, windowMs: 1000 });

		expect([limiter.allow('a', 0), limiter.allow('a', 1), limiter.allow('a', 2)]).toEqual([
			true,
			true,
			false,
		]);
	});

	test('keys do not share a window', () => {
		const limiter = createRateLimiter({ max: 1, windowMs: 1000 });

		expect(limiter.allow('a', 0)).toBe(true);
		expect(limiter.allow('b', 0)).toBe(true);
		expect(limiter.allow('a', 1)).toBe(false);
	});

	test('reset forgets a key at once', () => {
		const limiter = createRateLimiter({ max: 1, windowMs: 1000 });

		expect(limiter.allow('a', 0)).toBe(true);
		expect(limiter.allow('a', 1)).toBe(false);
		limiter.reset('a');
		expect(limiter.allow('a', 2)).toBe(true);
	});

	test('a new window starts after the old one ends', () => {
		const limiter = createRateLimiter({ max: 1, windowMs: 1000 });

		expect(limiter.allow('a', 0)).toBe(true);
		expect(limiter.allow('a', 999)).toBe(false);
		expect(limiter.allow('a', 1000)).toBe(true);
	});

	test('a max of 0 refuses everything', () => {
		expect(createRateLimiter({ max: 0, windowMs: 1000 }).allow('a', 0)).toBe(false);
	});
});
