import { api } from '../api';
import { isLowEndDevice } from '../device';
import { MODEL_ID } from '../embedding/protocol';
import { queryPlan } from './profile';
import { limitPerAuthor, mixPage, rankPosts } from './rank';
import { loadProfile } from './store';

const FEED_PAGE = 30;
const SEARCH_BUDGET = 30;
const SEARCH_BUDGET_LOW_END = 10;
const MAX_PER_AUTHOR = 3;

/**
 * The first page of the personalised feed. A share of the page is always the newest posts, so
 * fresh ones are never hidden and new tastes get found; one search per interest adds posts that
 * match the person's taste, and the client mixes the lists. With no usable profile (cold start, other model) or no search result it is just
 * the chronological page, so the feed never depends on the model. The cursor continues the
 * chronological feed past this page.
 */
export async function loadForYouFirstPage(userID: string | undefined) {
	const recent = await api.posts.getFeed(FEED_PAGE, undefined, 'all');
	const profile = userID ? await loadProfile(userID) : null;
	const plan =
		profile?.modelID === MODEL_ID
			? queryPlan(
					profile,
					Date.now(),
					isLowEndDevice() ? SEARCH_BUDGET_LOW_END : SEARCH_BUDGET,
				)
			: null;

	if (!plan) {
		return recent;
	}

	try {
		const now = Date.now();
		const searches = await Promise.all(
			plan.map(async ({ vector, limit }) => {
				const found = await api.vectors.search({ modelID: MODEL_ID, vector, limit });
				const candidates = found.candidates ?? [];
				const posts = candidates.length
					? ((await api.posts.batch(candidates.map((c) => c.postID))).posts ?? [])
					: [];

				return rankPosts(posts, new Map(candidates.map((c) => [c.postID, c.score])), now);
			}),
		);

		if (searches.every((posts) => posts.length === 0)) {
			return recent;
		}

		// Marked after mixing: a post found by both the search and the chronological list is one post.
		const matched = new Set(searches.flat().map((post) => post.postID));
		const posts = limitPerAuthor(mixPage(searches, recent.posts ?? []), MAX_PER_AUTHOR, userID);

		return {
			posts: posts.map((post) =>
				matched.has(post.postID) ? { ...post, vectorMatch: true } : post,
			),
			nextCursor: recent.nextCursor,
		};
	} catch {
		return recent;
	}
}
