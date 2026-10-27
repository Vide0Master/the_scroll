import type { FeedPost } from '@the-scroll/types';

const WEIGHT = { similarity: 0.6, recency: 0.3, popularity: 0.1 };
const RECENCY_HALF_LIFE_MS = 24 * 60 * 60 * 1000;
// Likes plus replies at which a post counts as fully popular.
const POPULAR_AT = 20;

/**
 * Orders candidate posts for one person. `similarity` is what the vector search reported for
 * each post (posts it did not find are not in the map and count as 0). The raw cosine of e5
 * models sits in a narrow band, so it is stretched to 0..1 across this set before it is weighed
 * against how fresh and how popular a post is.
 */
export function rankPosts(
	posts: FeedPost[],
	similarity: Map<string, number>,
	now: number,
): FeedPost[] {
	const known = [...similarity.values()];
	const lowest = Math.min(...known);
	const spread = Math.max(...known) - lowest;

	const score = (post: FeedPost) => {
		const raw = similarity.get(post.postID);
		const similar = raw === undefined ? 0 : spread > 0 ? (raw - lowest) / spread : 1;
		const age = Math.max(0, now - new Date(post.createdAt).getTime());
		const recent = 0.5 ** (age / RECENCY_HALF_LIFE_MS);
		const popular = Math.min(
			1,
			Math.log1p(post.likeCount + post.replyCount) / Math.log1p(POPULAR_AT),
		);

		return WEIGHT.similarity * similar + WEIGHT.recency * recent + WEIGHT.popularity * popular;
	};

	return posts
		.map((post) => ({ post, value: score(post) }))
		.sort((a, b) => b.value - a.value)
		.map(({ post }) => post);
}
