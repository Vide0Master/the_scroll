import { expect, test } from '@playwright/test';
import { isReservedUserName } from '../../../packages/types/src/types';

test.describe('isReservedUserName', () => {
	test('reserves the platform name whatever the case', () => {
		for (const name of ['thescroll', 'TheScroll', 'THESCROLL']) {
			expect(isReservedUserName(name)).toBe(true);
		}
	});

	test('reserves look-alikes that differ only by _, - or .', () => {
		for (const name of ['the_scroll', 'The-Scroll', 'the.scroll', 'the__scroll']) {
			expect(isReservedUserName(name)).toBe(true);
		}
	});

	test('leaves other names alone', () => {
		for (const name of [
			'scroll',
			'thescroller',
			'the_scrolls',
			'videomaster',
			'ab_thescroll',
		]) {
			expect(isReservedUserName(name)).toBe(false);
		}
	});
});
