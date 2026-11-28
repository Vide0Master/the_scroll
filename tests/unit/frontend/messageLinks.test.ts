import { expect, test } from '@playwright/test';
import { parseInternalLink } from '../../../services/frontend-service/src/scripts/messageLinks';

const origin = 'https://scroll.example';

test.describe('parseInternalLink', () => {
	test('knows posts, profiles, hashtags and searches of this site', () => {
		expect(parseInternalLink(`${origin}/post/abc-1`, origin)).toEqual({
			kind: 'post',
			postID: 'abc-1',
		});
		expect(parseInternalLink(` ${origin}/u/Ann `, origin)).toEqual({
			kind: 'profile',
			userName: 'Ann',
		});
		expect(parseInternalLink('/hashtag/Lighthouse', origin)).toEqual({
			kind: 'hashtag',
			tag: 'lighthouse',
		});
		expect(parseInternalLink(`${origin}/search?q=sea%20salt&tab=people`, origin)).toEqual({
			kind: 'search',
			query: 'sea salt',
		});
	});

	test('anything else stays an ordinary message', () => {
		for (const text of [
			'hello',
			`look ${origin}/post/abc`,
			`${origin}/post/abc and more`,
			'https://evil.example/post/abc',
			`${origin}/search`,
			`${origin}/search?q=`,
			`${origin}/settings`,
			`${origin}/post/a/b`,
			'',
		]) {
			expect(parseInternalLink(text, origin)).toBeNull();
		}
	});
});
