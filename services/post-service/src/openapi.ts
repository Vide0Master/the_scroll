/* eslint-disable @typescript-eslint/naming-convention -- keys are routes ("GET /posts/{id}"), status codes and media types */
import { REPORT_REASONS } from '@the-scroll/types';
import { s, statusDoc, type ApiDocs, type RouteDoc } from '@the-scroll/backend-core';

const posts = s.type('FeedPost', true);
const paged = {
	posts,
	nextCursor: s.str('Goes back as `cursor` for the next page; absent on the last page.'),
};
const limit = 'How many to return.';
const cursor = 'Page marker from the previous answer.';

const embedding = s.obj(
	{
		modelID: s.str('Id of the model that computed the vector.'),
		vector: s.arr(s.num(), 'Unit length, 2 to 4096 finite numbers; checked, never trusted.'),
	},
	['modelID', 'vector'],
);
const topics = s.arr(
	s.obj({ tag: s.str(), weight: s.num('Weights of a post sum to 1.') }, ['tag', 'weight']),
	'At most 5 topics the author device computed.',
);
const postBody = {
	content: s.str('Text, up to 2000 characters; hashtags and @mentions are parsed from it.'),
	mediaUrls: s.arr(s.str(), 'Up to 12 files uploaded earlier through media-service.'),
	mediaAlts: s.arr(s.str(), 'Description of each file, same order, up to 300 characters.'),
	embedding,
	topics,
};

const list = (
	summary: string,
	description: string,
	query: Record<string, string> = {},
): RouteDoc => ({
	summary,
	description,
	tag: 'posts',
	access: 'public',
	query: { 'limit?': limit, 'cursor?': cursor, ...query },
	returns: paged,
});

const reaction = (summary: string, extra = {}): RouteDoc => ({
	summary,
	tag: 'reactions',
	access: 'session',
	returns: extra,
	errors: { 404: 'No such post, or not visible to the account.' },
});

/** What post-service answers, keyed `METHOD /path`; checked by `tests/unit/openapi.spec.ts`. */
export const apiDocs: ApiDocs = {
	'POST /posts/': {
		summary: 'Create a post or a reply',
		description:
			'Saves the post, rebuilds its hashtag and mention links, reports the media it uses and hands the vector to vector-service. With `parentPostID` the post is a reply. A vector that cannot be indexed never loses the post.',
		tag: 'posts',
		access: 'session',
		body: s.obj({ ...postBody, parentPostID: s.uuid('The post this one answers.') }, [
			'content',
		]),
		returns: { post: s.type('FeedPost') },
		errors: {
			404: 'The parent post does not exist.',
			409: 'The parent post was deleted.',
			429: 'Too many posts.',
		},
	},
	'PATCH /posts/{postID}': {
		summary: 'Edit own post',
		description:
			'Replaces content, media and vector; only the author may edit, anyone else gets 404.',
		tag: 'posts',
		access: 'session',
		body: s.obj(postBody, ['content']),
		returns: { post: s.type('FeedPost') },
		errors: { 404: 'No such post or not the account’s own (one answer for both).' },
	},
	'DELETE /posts/{postID}': {
		summary: 'Delete own post',
		description:
			'Soft delete: content and media are cleared, media released, the vector removed; replies stay as placeholders.',
		tag: 'posts',
		access: 'session',
		errors: { 404: 'No such post or not the account’s own.' },
	},
	'GET /posts/{postID}': {
		summary: 'Read one post with the chain it answers',
		tag: 'posts',
		access: 'public',
		returns: { post: s.type('FeedPost'), ancestors: s.type('FeedPost', true) },
		errors: { 404: 'No such post.' },
	},
	'GET /posts/{postID}/replies': list(
		'Replies to a post, oldest first',
		'Direct replies; deleted ones appear as placeholders.',
	),
	'POST /posts/batch': {
		summary: 'Turn post ids into posts',
		description:
			'For the pointers a similarity search returned: up to 50 ids, answered in the order given, deleted and hidden posts left out.',
		tag: 'posts',
		access: 'session',
		body: s.obj({ ids: s.arr(s.uuid(), 'Up to 50 post ids.') }, ['ids']),
		returns: { posts },
	},
	'GET /posts/feed': list(
		'Chronological feed',
		'Newest first. `scope=following` (needs a session) lists only accounts the viewer follows. Authors under a vector penalty are left out for non-followers.',
		{
			'scope?': '`all` (default) or `following`.',
		},
	),
	'GET /posts/user/{authorID}': list('Posts or replies of one author', 'Newest first.', {
		'kind?': '`posts` (default) or `replies`.',
	}),
	'GET /posts/hashtag/{tag}': list('Posts carrying a hashtag', 'Newest first.'),
	'GET /posts/search': list(
		'Search posts',
		'Every word must appear, case-insensitive; a `#tag` word must be a hashtag of the post. Newest first, no relevance ranking by design.',
		{
			q: 'Search text, up to 100 characters.',
		},
	),
	'GET /posts/tags': {
		summary: 'Hashtag hints',
		description: 'Hashtags matching `q`, most used first, with how many posts carry each.',
		tag: 'search',
		access: 'public',
		query: {
			q: 'Start (or part) of a tag.',
			'match?': '`prefix` (default) or `contains`.',
			'limit?': limit,
		},
		returns: { tags: s.arr(s.obj({ tag: s.str(), count: s.int() })) },
	},
	'GET /posts/trending': {
		summary: 'Trending hashtags and accounts',
		description:
			'Likes and replies from other accounts over the last 3 days; plain counts, no ranking model.',
		tag: 'search',
		access: 'public',
		query: { 'limit?': limit },
		returns: {
			tags: s.arr(s.obj({ tag: s.str(), score: s.num() })),
			users: s.type('TrendingUser', true),
		},
	},
	'PUT /posts/{postID}/like': reaction('Like a post', { likeCount: s.int() }),
	'DELETE /posts/{postID}/like': reaction('Remove a like', { likeCount: s.int() }),
	'PUT /posts/{postID}/bookmark': reaction('Save a post privately'),
	'DELETE /posts/{postID}/bookmark': reaction('Remove a saved post'),
	'PUT /posts/{postID}/repost': reaction('Repost someone else’s post', { repostCount: s.int() }),
	'DELETE /posts/{postID}/repost': reaction('Undo a repost', { repostCount: s.int() }),
	'POST /posts/{postID}/view': reaction('Record that the account saw the post'),
	'GET /posts/bookmarks': {
		...list('Own saved posts', 'Newest post first.'),
		access: 'session',
	},
	'GET /posts/reposts/{userID}': list('Posts an account reposted', 'Newest post first.'),
	'POST /posts/{postID}/report': {
		summary: 'Report a post to the moderators',
		description: 'Asking twice is the same as once; the reporter is never disclosed.',
		tag: 'moderation',
		access: 'session',
		body: s.obj({ reason: s.oneOf(REPORT_REASONS), note: s.str('Up to 500 characters.') }, [
			'reason',
		]),
	},
	'GET /posts/moderation/list': {
		summary: 'Latest posts, removed ones included',
		tag: 'moderation',
		access: 'moderator',
		query: { 'limit?': limit },
		returns: { posts },
	},
	'DELETE /posts/{postID}/moderation': {
		summary: 'Remove any post as a moderator',
		description:
			'Soft delete like the author’s; the reason is kept for the record and never sent to clients.',
		tag: 'moderation',
		access: 'moderator',
		body: s.obj({ reason: s.str() }),
	},
	'GET /posts/admin/reports': {
		summary: 'Posts with open reports',
		tag: 'moderation',
		access: 'moderator',
		returns: { reports: s.type('ReportedPost', true) },
	},
	'POST /posts/admin/reports/{postID}/dismiss': {
		summary: 'Close the open reports of a post',
		tag: 'moderation',
		access: 'moderator',
	},
	'GET /posts/admin/violations': {
		summary: 'Vector violation ledger',
		description: 'The last 100 entries, newest first, withdrawn ones included.',
		tag: 'penalties',
		access: 'moderator',
		returns: { violations: s.type('ViolationItem', true) },
	},
	'DELETE /posts/admin/violations/{id}': {
		summary: 'Withdraw a violation',
		description: 'It stays in the ledger but stops counting towards the penalty.',
		tag: 'penalties',
		access: 'moderator',
		errors: { 404: 'No such violation.' },
	},
	'POST /posts/{postID}/audit': {
		summary: 'Audit a post’s vector against its text',
		description:
			'vector-service recomputes the vector from the text; a mismatch becomes a violation.',
		tag: 'penalties',
		access: 'moderator',
		returns: {
			result: s.oneOf(['match', 'mismatch', 'unverifiable']),
			cosine: s.num(),
			isNewViolation: s.bool(),
			level: s.int('Penalty level after the audit.'),
		},
	},
	'GET /posts/admin/metrics': {
		summary: 'Post counters for the admin panel',
		tag: 'admin',
		access: 'moderator',
		returns: { metrics: s.type('PostMetrics') },
	},

	'DELETE /internal/users/{userID}': {
		summary: 'Remove everything an account left',
		description:
			'Called by user-service before it deletes the account: soft-deletes posts, releases files and vectors, drops likes, views and mention links.',
		tag: 'internal',
		access: 'internal',
	},
	'GET /internal/penalties/active': {
		summary: 'Authors under an active penalty',
		tag: 'internal',
		access: 'internal',
		returns: { userIDs: s.arr(s.str()) },
	},
	...statusDoc,
};
