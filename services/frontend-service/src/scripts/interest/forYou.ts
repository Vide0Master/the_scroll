import type { FeedPost } from '@the-scroll/types';
import { api } from '../api';
import { isLowEndDevice } from '../device';
import { MODEL_ID } from '../embedding/protocol';
import { queryVector } from './profile';
import { limitPerAuthor, rankPosts } from './rank';
import { loadProfile } from './store';

const FEED_PAGE = 30;
const SEARCH_LIMIT = 30;
const SEARCH_LIMIT_LOW_END = 10;
const MAX_PER_AUTHOR = 3;

/**
 * The first page of the personalised feed. The newest posts always take part, so fresh ones are
 * never hidden; the vector search adds posts that match the person's taste, and the client
 * orders the lot. With no usable profile (cold start, other model) or no search result it is just
 * the chronological page, so the feed never depends on the model. The cursor continues the
 * chronological feed past this page.
 */
export async function loadForYouFirstPage(userID: string | undefined) {
	const recent = await api.posts.getFeed(FEED_PAGE, undefined, 'all');
	const profile = userID ? await loadProfile(userID) : null;
	const query = profile?.modelID === MODEL_ID ? queryVector(profile, Date.now()) : null;

	if (!query) {
		return recent;
	}

	try {
		const found = await api.vectors.search({
			modelID: MODEL_ID,
			vector: query,
			limit: isLowEndDevice() ? SEARCH_LIMIT_LOW_END : SEARCH_LIMIT,
		});
		const candidates = found.candidates ?? [];
		const fetched = candidates.length
			? ((await api.posts.batch(candidates.map((c) => c.postID))).posts ?? [])
			: [];

		if (fetched.length === 0) {
			return recent;
		}

		const pool = new Map<string, FeedPost>();
		for (const post of [...(recent.posts ?? []), ...fetched]) {
			pool.set(post.postID, post);
		}

		const similarity = new Map(candidates.map((c) => [c.postID, c.score]));
		return {
			posts: limitPerAuthor(
				rankPosts([...pool.values()], similarity, Date.now()),
				MAX_PER_AUTHOR,
				userID,
			),
			nextCursor: recent.nextCursor,
		};
	} catch {
		return recent;
	}
}
