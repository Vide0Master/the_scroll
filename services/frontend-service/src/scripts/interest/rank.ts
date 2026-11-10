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

/**
 * Keeps at most `max` posts of one author in front, in ranked order; the rest follow after the
 * others, not dropped. Your own posts are not counted. One account that floods the candidates
 * therefore cannot fill a page.
 */
export function limitPerAuthor(posts: FeedPost[], max: number, viewerID?: string): FeedPost[] {
	const taken = new Map<string, number>();
	const front: FeedPost[] = [];
	const rest: FeedPost[] = [];

	for (const post of posts) {
		const count = taken.get(post.authorID) ?? 0;

		if (post.authorID === viewerID || count < max) {
			front.push(post);
			taken.set(post.authorID, count + 1);
		} else {
			rest.push(post);
		}
	}

	return [...front, ...rest];
}

/** Share of a page taken from the newest posts, whatever the person's taste: how new tastes are found. */
export const CHRONOLOGICAL_SHARE = 0.3;

/**
 * The page as the interests' lists interleaved by their share of results, with the newest posts
 * mixed in at fixed positions. `perInterest` lists are in each interest's own order, `recent` is
 * chronological. A post appears once; when one source runs dry the others fill its places.
 */
export function mixPage(perInterest: FeedPost[][], recent: FeedPost[]): FeedPost[] {
	const sizes = perInterest.map((list) => list.length);
	const total = sizes.reduce((a, b) => a + b, 0);
	const taken = perInterest.map(() => 0);
	const queues = perInterest.map((list) => [...list]);
	const chronology = [...recent];
	const used = new Set<string>();
	const page: FeedPost[] = [];

	const pull = (queue: FeedPost[]) => {
		while (queue.length) {
			const post = queue.shift()!;

			if (!used.has(post.postID)) {
				used.add(post.postID);
				return post;
			}
		}

		return null;
	};
	// The interest furthest behind its share goes next.
	const nextInterest = () =>
		queues
			.map((_, n) => ({ n, behind: sizes[n] / total - taken[n] / (page.length + 1) }))
			.filter(({ n }) => queues[n].length)
			.sort((a, b) => b.behind - a.behind)[0]?.n;

	for (let i = 0; i < total + recent.length; i++) {
		const wantsRecent =
			Math.floor((i + 1) * CHRONOLOGICAL_SHARE) > Math.floor(i * CHRONOLOGICAL_SHARE);
		let post = wantsRecent ? pull(chronology) : null;

		for (let n = nextInterest(); !post && n !== undefined; n = nextInterest()) {
			post = pull(queues[n]);
			taken[n]++;
		}

		post ??= pull(chronology);

		if (post) {
			page.push(post);
		}
	}

	return page;
}
