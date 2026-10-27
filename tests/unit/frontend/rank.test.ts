import { expect, test } from '@playwright/test';
import type { FeedPost } from '@the-scroll/types';
import {
	limitPerAuthor,
	rankPosts,
} from '../../../services/frontend-service/src/scripts/interest/rank';

const NOW = Date.UTC(2026, 9, 28, 12);
const HOUR = 60 * 60 * 1000;

const post = (postID: string, hoursOld: number, likes = 0, authorID = postID): FeedPost =>
	({
		postID,
		authorID,
		createdAt: new Date(NOW - hoursOld * HOUR).toISOString(),
		likeCount: likes,
		replyCount: 0,
	}) as FeedPost;

const ids = (posts: FeedPost[]) => posts.map((p) => p.postID);

test.describe('rankPosts', () => {
	test('without any similarity it is newest first', () => {
		const ranked = rankPosts(
			[post('old', 48), post('new', 1), post('mid', 20)],
			new Map(),
			NOW,
		);

		expect(ids(ranked)).toEqual(['new', 'mid', 'old']);
	});

	test('a close match beats a newer post', () => {
		const ranked = rankPosts(
			[post('new', 1), post('match', 30)],
			new Map([
				['match', 0.9],
				['new', 0.8],
			]),
			NOW,
		);

		expect(ids(ranked)).toEqual(['match', 'new']);
	});

	test('the narrow cosine band is stretched, so the best of the set counts fully', () => {
		const ranked = rankPosts(
			[post('a', 5), post('b', 5)],
			new Map([
				['a', 0.861],
				['b', 0.87],
			]),
			NOW,
		);

		expect(ids(ranked)).toEqual(['b', 'a']);
	});

	test('popularity breaks a tie between equally fresh, equally similar posts', () => {
		const ranked = rankPosts([post('quiet', 5), post('loved', 5, 15)], new Map(), NOW);

		expect(ids(ranked)).toEqual(['loved', 'quiet']);
	});

	test('keeps every post, once', () => {
		const posts = [post('a', 1), post('b', 2), post('c', 3)];

		expect(ids(rankPosts(posts, new Map([['b', 0.5]]), NOW)).sort()).toEqual(['a', 'b', 'c']);
	});
});

test.describe('limitPerAuthor', () => {
	const flood = [
		post('a1', 1, 0, 'a'),
		post('a2', 1, 0, 'a'),
		post('a3', 1, 0, 'a'),
		post('b1', 1, 0, 'b'),
		post('a4', 1, 0, 'a'),
	];

	test('moves posts past the limit behind everyone else, losing none', () => {
		expect(ids(limitPerAuthor(flood, 2))).toEqual(['a1', 'a2', 'b1', 'a3', 'a4']);
	});

	test('does not count the viewer’s own posts', () => {
		expect(ids(limitPerAuthor(flood, 1, 'a'))).toEqual(ids(flood));
	});
});
