import { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import {
	createSharedRateLimiter,
	failResponse,
	okResponse,
	redisUrlFromEnv,
	requireRole,
	MediaUsageError,
	type MediaUsageClient,
} from '@the-scroll/backend-core';
import { validateUserSessionViaService } from '../../lib/authValidator';
import { fetchFollowingIDs } from '../../lib/following';
import { fetchHiddenIDs, isBlockedBetween } from '../../lib/relations';
import type { Notifier } from '../../lib/notifier';
import type { VectorClient } from '../../lib/vectors';
import {
	auditPost,
	cancelViolation,
	listViolations,
	penalizedAuthorIDs,
	reactToRejectedVector,
} from '../penalties/penalties';
import { batchSchema, semanticsSchema } from './semantics';
import { config } from '../../config/env';
import {
	BAN_REASON_MAX_LENGTH,
	MEDIA_ALT_MAX_LENGTH,
	POST_CONTENT_MAX_LENGTH,
	POST_MEDIA_MAX_FILES,
	REPORT_NOTE_MAX_LENGTH,
	REPORT_REASONS,
	normalizeHashtag,
	SEARCH_QUERY_MAX_LENGTH,
	Types,
} from '@the-scroll/types';
import { embeddingText } from '@the-scroll/embedding';
import {
	ParentDeletedError,
	ParentNotFoundError,
	createPost,
	deletePost,
	addBookmark,
	cursorFilter,
	getBookmarks,
	getReposts,
	repostPost,
	unrepostPost,
	removeBookmark,
	dismissReports,
	getFeed,
	resolveAuthors,
	getPostAuthorID,
	getReportedPosts,
	getModerationPosts,
	getPostByID,
	getPostsByIDs,
	getPostsByAuthor,
	getPostsByHashtag,
	getReplies,
	presentPost,
	removePostAsModerator,
	reportPost,
	searchPosts,
	searchTags,
	updatePost,
} from './posts.service';
import {
	getPostMetrics,
	getTrends,
	likePost,
	recordView,
	resolveTrendingUsers,
	unlikePost,
} from './popularity';
import { parseSearchQuery } from './search';

const embeddedPostLimiter = createSharedRateLimiter({
	name: 'embedded-posts',
	max: config.embeddedPostsPerHour,
	windowMs: 60 * 60 * 1000,
	redisUrl: redisUrlFromEnv(),
});

// Reports a person may file per hour; past it the answer is 429 (counted across all instances).
const reportLimiter = createSharedRateLimiter({
	name: 'reports',
	max: 20,
	windowMs: 60 * 60 * 1000,
	redisUrl: redisUrlFromEnv(),
});

export interface PostsRoutesOptions {
	userServiceUrl: string;
	/** Shared secret for calls to user-service's /internal routes. */
	internalToken?: string;
	media: MediaUsageClient;
	notifier: Notifier;
	vectors: VectorClient;
}

// Media-service refused the files or is down: the write did not happen.
function sendMediaError(reply: FastifyReply, error: unknown) {
	if (error instanceof MediaUsageError) {
		return error.code === 'mediaNotOwned'
			? reply
					.code(403)
					.send(failResponse('mediaNotOwned', 'You can only attach your own uploads.'))
			: reply
					.code(502)
					.send(failResponse('mediaUnavailable', 'Media service is unavailable.'));
	}

	throw error;
}

const MAX_MEDIA_URL_LENGTH = 2048;

// Shared by create and update: content or media required, content within the length limit, media
// an array of reasonably-sized URL strings within the per-post file count. Returns an error code
// for `failResponse`, or null when the input is valid.
function validatePostInput(
	content: unknown,
	mediaUrls: unknown,
	mediaAlts: unknown,
): string | null {
	if (typeof content !== 'string') {
		return 'malformed';
	}

	const media = mediaUrls ?? [];

	if (!Array.isArray(media)) {
		return 'malformed';
	}

	if (!content.trim() && media.length === 0) {
		return 'emptyPost';
	}

	if (content.length > POST_CONTENT_MAX_LENGTH) {
		return 'contentTooLong';
	}

	if (media.length > POST_MEDIA_MAX_FILES) {
		return 'tooManyFiles';
	}

	if (
		!media.every(
			(url) =>
				typeof url === 'string' && url.length > 0 && url.length <= MAX_MEDIA_URL_LENGTH,
		)
	) {
		return 'invalidMedia';
	}

	const alts = mediaAlts ?? [];

	if (
		!Array.isArray(alts) ||
		alts.length > media.length ||
		!alts.every((alt) => typeof alt === 'string' && alt.length <= MEDIA_ALT_MAX_LENGTH)
	) {
		return 'invalidMedia';
	}

	return null;
}

/** `mediaAlts`, same length and order as `mediaUrls`: missing or trailing entries become ''. */
function normalizeMediaAlts(mediaUrls: string[], mediaAlts: string[] | undefined): string[] {
	return mediaUrls.map((_, index) => (mediaAlts?.[index] ?? '').trim());
}

function sendValidationError(reply: FastifyReply, code: string) {
	const messages: Record<string, string> = {
		malformed: 'Request has an invalid content or mediaUrls field.',
		emptyPost: 'Post must contain text content or media files.',
		contentTooLong: `Post content must be at most ${POST_CONTENT_MAX_LENGTH} characters.`,
		tooManyFiles: `A post can have at most ${POST_MEDIA_MAX_FILES} media files.`,
		invalidMedia: 'Each media URL must be a non-empty string.',
	};

	return reply.code(400).send(failResponse(code, messages[code] ?? 'Invalid request.'));
}

export const postsRoutes: FastifyPluginAsync<PostsRoutesOptions> = async (fastify, options) => {
	// The optional embedding and topics a client computed. Null means the reply was already sent.
	const readSemantics = async (
		reply: FastifyReply,
		body: { content?: unknown; embedding?: unknown; topics?: unknown },
	) => {
		const parsed = semanticsSchema.safeParse({
			embedding: body.embedding,
			topics: body.topics,
		});

		// A vector of no text at all is not a description of anything.
		const hasText = typeof body.content === 'string' && body.content.trim().length > 0;

		if (!parsed.success || (parsed.data.embedding && !hasText)) {
			void reply
				.code(400)
				.send(failResponse('invalidSemantics', 'Embedding or topics are invalid.'));
			return null;
		}

		if (
			parsed.data.embedding &&
			(await options.vectors.check(parsed.data.embedding)) === 'invalid'
		) {
			void reply
				.code(400)
				.send(failResponse('invalidSemantics', 'Embedding does not fit the model.'));
			return null;
		}

		return parsed.data;
	};

	// Accounts whose posts this viewer does not want in lists; nobody for a guest.
	const hiddenOf = async (request: FastifyRequest): Promise<string[]> => {
		const token = request.cookies.accessToken;
		return token ? fetchHiddenIDs(options.userServiceUrl, token) : [];
	};

	// Accounts under a vector penalty are left out of lists for people who do not follow them
	// (feed, search, hashtags, the For you candidates); profiles, threads and followers' views
	// are untouched. `hiddenOf` plus this is what a list excludes.
	const hiddenInLists = async (request: FastifyRequest): Promise<string[]> => {
		const hidden = await hiddenOf(request);
		const penalized = await penalizedAuthorIDs();

		if (penalized.size === 0) {
			return hidden;
		}

		const token = request.cookies.accessToken;
		const followed = new Set(
			(token ? await fetchFollowingIDs(options.userServiceUrl, token) : null) ?? [],
		);
		const viewerID = await viewerOf(request);

		// The author still sees their own posts.
		if (viewerID) {
			followed.add(viewerID);
		}

		return [...hidden, ...[...penalized].filter((id) => !followed.has(id))];
	};

	// Listings are public, but a signed-in viewer also learns which posts they liked. A missing or
	// stale session just means "nobody": it must not turn a public read into a 401.
	const viewerOf = async (request: FastifyRequest): Promise<string | null> => {
		const token = request.cookies.accessToken;

		if (!token) {
			return null;
		}

		const user = await validateUserSessionViaService(token, options.userServiceUrl);
		return user?.userID ?? null;
	};

	fastify.post<{
		// eslint-disable-next-line @typescript-eslint/naming-convention
		Body: Types['api']['posts']['create']['req'];
		// eslint-disable-next-line @typescript-eslint/naming-convention
		Reply: Types['api']['posts']['create']['res'];
	}>('/', { preHandler: [fastify.authenticate] }, async (request, reply) => {
		const { content, mediaUrls, mediaAlts, parentPostID } = request.body;

		const validationError = validatePostInput(content, mediaUrls, mediaAlts);
		if (validationError) {
			return sendValidationError(reply, validationError);
		}

		const semantics = await readSemantics(reply, request.body);

		if (!semantics) {
			return reply;
		}

		if (
			parentPostID !== undefined &&
			(typeof parentPostID !== 'string' ||
				parentPostID.length === 0 ||
				parentPostID.length > 64)
		) {
			return reply.code(400).send(failResponse('malformedPostID', 'Post id is invalid.'));
		}

		const alts = normalizeMediaAlts(mediaUrls || [], mediaAlts);

		// Nobody replies across a block, whoever blocked whom.
		const parentAuthorID = parentPostID ? await getPostAuthorID(parentPostID) : null;

		if (
			parentAuthorID &&
			parentAuthorID !== request.userID &&
			(await isBlockedBetween(
				options.userServiceUrl,
				options.internalToken,
				request.userID!,
				parentAuthorID,
			))
		) {
			return reply
				.code(403)
				.send(failResponse('blocked', 'You cannot reply to this account.'));
		}

		try {
			const post = await createPost(
				request.userID!,
				content || '',
				mediaUrls || [],
				alts,
				options.media,
				parentPostID,
				options.userServiceUrl,
				options.notifier,
				semantics.topics,
			);

			if (semantics.embedding && (await embeddedPostLimiter.allow(request.userID!))) {
				const outcome = await options.vectors.put(post.postID, semantics.embedding, {
					text: embeddingText(content || '', alts),
					authorID: request.userID!,
				});

				if (outcome.isViolation) {
					await reactToRejectedVector(request.userID!, post.postID, options.notifier);
				}
			}

			return reply.code(201).send(
				okResponse({
					post: await presentPost(post, options.userServiceUrl, true, request.userID),
				}),
			);
		} catch (error) {
			if (error instanceof ParentNotFoundError) {
				return reply
					.code(404)
					.send(failResponse('parentNotFound', 'The post you reply to does not exist.'));
			}

			if (error instanceof ParentDeletedError) {
				return reply
					.code(409)
					.send(failResponse('parentDeleted', 'The post you reply to was deleted.'));
			}

			return sendMediaError(reply, error);
		}
	});

	fastify.patch<{
		// eslint-disable-next-line @typescript-eslint/naming-convention
		Params: { postID: string };
		// eslint-disable-next-line @typescript-eslint/naming-convention
		Body: Types['api']['posts']['update']['req'];
		// eslint-disable-next-line @typescript-eslint/naming-convention
		Reply: Types['api']['posts']['update']['res'];
	}>('/:postID', { preHandler: [fastify.authenticate] }, async (request, reply) => {
		const { postID } = request.params;
		const { content, mediaUrls, mediaAlts } = request.body;

		if (postID.length === 0 || postID.length > 64) {
			return reply.code(400).send(failResponse('malformedPostID', 'Post id is invalid.'));
		}

		const validationError = validatePostInput(content, mediaUrls, mediaAlts);
		if (validationError) {
			return sendValidationError(reply, validationError);
		}

		const semantics = await readSemantics(reply, request.body);

		if (!semantics) {
			return reply;
		}

		const alts = normalizeMediaAlts(mediaUrls || [], mediaAlts);
		let post;

		try {
			post = await updatePost(
				postID,
				request.userID!,
				content,
				mediaUrls || [],
				alts,
				options.media,
				options.userServiceUrl,
				semantics.topics,
			);
		} catch (error) {
			return sendMediaError(reply, error);
		}

		if (!post) {
			// Doesn't distinguish "no such post" from "not yours": either way there is nothing
			// this caller may edit.
			return reply
				.code(404)
				.send(failResponse('postNotFound', 'Post not found or not editable by you.'));
		}

		// Only after the ownership-checked update: nobody may overwrite another author's pointer.
		if (semantics.embedding && (await embeddedPostLimiter.allow(request.userID!))) {
			const outcome = await options.vectors.put(postID, semantics.embedding, {
				text: embeddingText(content || '', alts),
				authorID: request.userID!,
			});

			if (outcome.isViolation) {
				await reactToRejectedVector(request.userID!, postID, options.notifier);
			}
		}

		return reply.code(200).send(
			okResponse({
				post: await presentPost(post, options.userServiceUrl, false, request.userID),
			}),
		);
	});

	fastify.delete<{
		// eslint-disable-next-line @typescript-eslint/naming-convention
		Params: { postID: string };
		// eslint-disable-next-line @typescript-eslint/naming-convention
		Reply: Types['api']['posts']['remove']['res'];
	}>('/:postID', { preHandler: [fastify.authenticate] }, async (request, reply) => {
		const { postID } = request.params;

		if (postID.length === 0 || postID.length > 64) {
			return reply.code(400).send(failResponse('malformedPostID', 'Post id is invalid.'));
		}

		try {
			const isDeleted = await deletePost(postID, request.userID!, options.media);

			if (!isDeleted) {
				return reply
					.code(404)
					.send(failResponse('postNotFound', 'Post not found or not deletable by you.'));
			}

			await options.vectors.remove(postID);

			return reply.code(200).send(okResponse({}));
		} catch (error) {
			return sendMediaError(reply, error);
		}
	});

	// Moderators and admins only. Different path from the author's own DELETE on purpose: this one
	// is allowed on posts that are not yours and records who did it.
	fastify.delete<{
		// eslint-disable-next-line @typescript-eslint/naming-convention
		Params: { postID: string };
		// eslint-disable-next-line @typescript-eslint/naming-convention
		Body: { reason?: string } | undefined;
		// eslint-disable-next-line @typescript-eslint/naming-convention
		Reply: Types['api']['posts']['moderate']['res'];
	}>(
		'/:postID/moderation',
		{ preHandler: [fastify.authenticate, requireRole('ADMIN', 'MODERATOR')] },
		async (request, reply) => {
			const { postID } = request.params;
			const reason = request.body?.reason;

			if (
				postID.length === 0 ||
				postID.length > 64 ||
				(reason !== undefined &&
					(typeof reason !== 'string' || reason.length > BAN_REASON_MAX_LENGTH))
			) {
				return reply
					.code(400)
					.send(failResponse('malformedRequest', 'Request is invalid.'));
			}

			try {
				const removed = await removePostAsModerator(
					postID,
					request.userID!,
					reason?.trim(),
					options.media,
				);

				if (!removed) {
					return reply
						.code(404)
						.send(failResponse('postNotFound', 'Post not found or already deleted.'));
				}

				await options.vectors.remove(postID);
				await options.notifier.notice(
					removed.authorID,
					'A moderator removed one of your posts for breaking the rules of the platform.' +
						(reason?.trim() ? ` Reason: ${reason.trim()}` : ''),
				);

				return reply.code(200).send(okResponse({}));
			} catch (error) {
				return sendMediaError(reply, error);
			}
		},
	);

	// A moderator audits a reported post: its stored vector against its text. Only a mismatch
	// found here (never an opinion) counts as a violation of the author.
	// eslint-disable-next-line @typescript-eslint/naming-convention
	fastify.post<{ Params: { postID: string } }>(
		'/:postID/audit',
		{ preHandler: [fastify.authenticate, requireRole('ADMIN', 'MODERATOR')] },
		async (request, reply) => {
			const { postID } = request.params;

			if (postID.length === 0 || postID.length > 64) {
				return reply.code(400).send(failResponse('malformedPostID', 'Post id is invalid.'));
			}

			const outcome = await auditPost(postID, request.userID!, options);

			return outcome.result === 'notFound'
				? reply.code(404).send(failResponse('postNotFound', 'Post not found.'))
				: reply.code(200).send(okResponse(outcome));
		},
	);

	// The violation ledger: newest first, cancelled ones included and marked.
	// eslint-disable-next-line @typescript-eslint/naming-convention
	fastify.get<{ Querystring: { authorID?: string } }>(
		'/admin/violations',
		{ preHandler: [fastify.authenticate, requireRole('ADMIN', 'MODERATOR')] },
		async (request, reply) => {
			const rows = await listViolations(request.query.authorID);
			const authors = await resolveAuthors(
				[...new Set(rows.map((row) => row.authorID))],
				options.userServiceUrl,
			);

			return reply.code(200).send(
				okResponse({
					violations: rows.map((row) => {
						const author = authors.get(row.authorID);

						return {
							...row,
							author: author && {
								userName: author.userName,
								visibleName: author.visibleName,
							},
						};
					}),
				}),
			);
		},
	);

	// A moderator may withdraw a violation; it stays in the history and stops counting.
	// eslint-disable-next-line @typescript-eslint/naming-convention
	fastify.delete<{ Params: { id: string } }>(
		'/admin/violations/:id',
		{ preHandler: [fastify.authenticate, requireRole('ADMIN', 'MODERATOR')] },
		async (request, reply) =>
			(await cancelViolation(request.params.id, request.userID!))
				? reply.code(200).send(okResponse())
				: reply.code(404).send(failResponse('notFound', 'Violation not found.')),
	);

	// Flags someone else's post to the moderators. Needs a session; the reporter stays hidden from
	// everybody, moderators included.
	// eslint-disable-next-line @typescript-eslint/naming-convention
	fastify.post<{ Params: { postID: string }; Body: Types['api']['posts']['report']['req'] }>(
		'/:postID/report',
		{ preHandler: [fastify.authenticate] },
		async (request, reply) => {
			const { postID } = request.params;
			const reason = request.body?.reason;
			const note = request.body?.note;

			if (
				postID.length === 0 ||
				postID.length > 64 ||
				!REPORT_REASONS.includes(reason) ||
				(note !== undefined &&
					(typeof note !== 'string' || note.length > REPORT_NOTE_MAX_LENGTH))
			) {
				return reply
					.code(400)
					.send(failResponse('malformedReport', 'A valid reason is needed.'));
			}

			if (!(await reportLimiter.allow(request.userID!))) {
				return reply.code(429).send({
					...failResponse('tooManyReports', 'Too many reports. Try again later.'),
					retryAfter: 3600,
				});
			}

			const result = await reportPost(postID, request.userID!, reason, note?.trim());

			if (result === 'notFound') {
				return reply.code(404).send(failResponse('postNotFound', 'Post not found.'));
			}

			if (result === 'ownPost') {
				return reply
					.code(409)
					.send(failResponse('ownPost', 'You cannot report your own post.'));
			}

			return reply.code(200).send(okResponse());
		},
	);

	// Two path segments, so it cannot be taken for a post id.
	// Public like the listings. Takes pointers (from a similarity search) and returns the posts,
	// so the server never decides which posts a person sees.
	fastify.post<{
		// eslint-disable-next-line @typescript-eslint/naming-convention
		Body: Types['api']['posts']['batch']['req'];
		// eslint-disable-next-line @typescript-eslint/naming-convention
		Reply: Types['api']['posts']['batch']['res'];
	}>('/batch', async (request, reply) => {
		const parsed = batchSchema.safeParse(request.body);

		if (!parsed.success) {
			return reply.code(400).send(failResponse('malformedPostID', 'Post ids are invalid.'));
		}

		const posts = await getPostsByIDs(
			parsed.data.ids,
			options.userServiceUrl,
			await viewerOf(request),
			await hiddenInLists(request),
		);

		return reply.code(200).send(okResponse({ posts }));
	});

	fastify.get<{
		// eslint-disable-next-line @typescript-eslint/naming-convention
		Querystring: { limit?: string };
	}>(
		'/moderation/list',
		{ preHandler: [fastify.authenticate, requireRole('ADMIN', 'MODERATOR')] },
		async (request, reply) => {
			const limit = Math.min(Math.max(Number(request.query.limit) || 50, 1), 100);
			const posts = await getModerationPosts(limit, options.userServiceUrl, request.userID);

			return reply.code(200).send({ posts });
		},
	);

	fastify.get<{
		// eslint-disable-next-line @typescript-eslint/naming-convention
		Params: { postID: string };
		// eslint-disable-next-line @typescript-eslint/naming-convention
		Reply: Types['api']['posts']['getOne']['res'];
	}>('/:postID', async (request, reply) => {
		const { postID } = request.params;

		if (postID.length === 0 || postID.length > 64) {
			return reply.code(400).send(failResponse('malformedPostID', 'Post id is invalid.'));
		}

		const thread = await getPostByID(postID, options.userServiceUrl, await viewerOf(request));

		if (!thread) {
			return reply.code(404).send(failResponse('postNotFound', 'Post not found.'));
		}

		return reply.code(200).send(okResponse(thread));
	});

	// eslint-disable-next-line @typescript-eslint/naming-convention
	fastify.get<{ Params: { postID: string }; Querystring: { limit?: string; cursor?: string } }>(
		'/:postID/replies',
		async (request, reply) => {
			const { postID } = request.params;

			if (postID.length === 0 || postID.length > 64) {
				return reply.code(400).send(failResponse('malformedPostID', 'Post id is invalid.'));
			}

			const limit = Math.min(Math.max(Number(request.query.limit) || 30, 1), 50);
			const after = request.query.cursor
				? cursorFilter(request.query.cursor, 'newer')
				: undefined;

			if (after === null) {
				return reply
					.code(400)
					.send(failResponse('invalidCursor', 'The cursor is not valid.'));
			}

			const page = await getReplies(
				postID,
				limit,
				options.userServiceUrl,
				await viewerOf(request),
				after,
				await hiddenOf(request),
			);

			return reply.code(200).send(page);
		},
	);

	// Two path segments (or a fixed word), so none of these can be taken for a post id.
	fastify.get(
		'/admin/reports',
		{ preHandler: [fastify.authenticate, requireRole('ADMIN', 'MODERATOR')] },
		async (request, reply) =>
			reply.code(200).send(
				okResponse({
					reports: await getReportedPosts(50, options.userServiceUrl, request.userID),
				}),
			),
	);

	// eslint-disable-next-line @typescript-eslint/naming-convention
	fastify.post<{ Params: { postID: string } }>(
		'/admin/reports/:postID/dismiss',
		{ preHandler: [fastify.authenticate, requireRole('ADMIN', 'MODERATOR')] },
		async (request, reply) => {
			const { postID } = request.params;

			if (postID.length === 0 || postID.length > 64) {
				return reply.code(400).send(failResponse('malformedPostID', 'Post id is invalid.'));
			}

			if ((await dismissReports(postID, request.userID!)) === 0) {
				return reply
					.code(404)
					.send(failResponse('noOpenReports', 'This post has no open reports.'));
			}

			return reply.code(200).send(okResponse());
		},
	);

	fastify.get(
		'/admin/metrics',
		{ preHandler: [fastify.authenticate, requireRole('ADMIN', 'MODERATOR')] },
		async (_request, reply) => reply.code(200).send({ metrics: await getPostMetrics() }),
	);

	// Hashtags and authors that got the most likes and replies from others in the last days.
	// eslint-disable-next-line @typescript-eslint/naming-convention
	fastify.get<{ Querystring: { limit?: string } }>('/trending', async (request, reply) => {
		const limit = Math.min(Math.max(Number(request.query.limit) || 5, 1), 20);
		const trends = await getTrends(limit);
		// People under a vector penalty are not suggested.
		const penalized = await penalizedAuthorIDs();
		const users = await resolveTrendingUsers(
			trends.users.filter((entry) => !penalized.has(entry.userID)),
			options.userServiceUrl,
		);

		return reply.code(200).send({ tags: trends.tags, users });
	});

	// eslint-disable-next-line @typescript-eslint/naming-convention
	fastify.put<{ Params: { postID: string } }>(
		'/:postID/like',
		{ preHandler: [fastify.authenticate] },
		async (request, reply) => {
			const { postID } = request.params;

			if (postID.length === 0 || postID.length > 64) {
				return reply.code(400).send(failResponse('malformedPostID', 'Post id is invalid.'));
			}

			const likeCount = await likePost(postID, request.userID!, options.notifier);

			return likeCount === null
				? reply.code(404).send(failResponse('postNotFound', 'Post not found.'))
				: reply.code(200).send(okResponse({ likeCount }));
		},
	);

	// eslint-disable-next-line @typescript-eslint/naming-convention
	fastify.delete<{ Params: { postID: string } }>(
		'/:postID/like',
		{ preHandler: [fastify.authenticate] },
		async (request, reply) => {
			const { postID } = request.params;

			if (postID.length === 0 || postID.length > 64) {
				return reply.code(400).send(failResponse('malformedPostID', 'Post id is invalid.'));
			}

			const likeCount = await unlikePost(postID, request.userID!);

			return likeCount === null
				? reply.code(404).send(failResponse('postNotFound', 'Post not found.'))
				: reply.code(200).send(okResponse({ likeCount }));
		},
	);

	// eslint-disable-next-line @typescript-eslint/naming-convention
	fastify.put<{ Params: { postID: string } }>(
		'/:postID/bookmark',
		{ preHandler: [fastify.authenticate] },
		async (request, reply) => {
			const { postID } = request.params;

			if (postID.length === 0 || postID.length > 64) {
				return reply.code(400).send(failResponse('malformedPostID', 'Post id is invalid.'));
			}

			return (await addBookmark(postID, request.userID!))
				? reply.code(200).send(okResponse({}))
				: reply.code(404).send(failResponse('postNotFound', 'Post not found.'));
		},
	);

	// eslint-disable-next-line @typescript-eslint/naming-convention
	fastify.delete<{ Params: { postID: string } }>(
		'/:postID/bookmark',
		{ preHandler: [fastify.authenticate] },
		async (request, reply) => {
			const { postID } = request.params;

			if (postID.length === 0 || postID.length > 64) {
				return reply.code(400).send(failResponse('malformedPostID', 'Post id is invalid.'));
			}

			await removeBookmark(postID, request.userID!);
			return reply.code(200).send(okResponse({}));
		},
	);

	// eslint-disable-next-line @typescript-eslint/naming-convention
	fastify.put<{ Params: { postID: string } }>(
		'/:postID/repost',
		{ preHandler: [fastify.authenticate] },
		async (request, reply) => {
			const { postID } = request.params;

			if (postID.length === 0 || postID.length > 64) {
				return reply.code(400).send(failResponse('malformedPostID', 'Post id is invalid.'));
			}

			const result = await repostPost(postID, request.userID!, options.notifier);

			if (result === 'notFound') {
				return reply.code(404).send(failResponse('postNotFound', 'Post not found.'));
			}

			return result === 'ownPost'
				? reply.code(400).send(failResponse('ownPost', 'You cannot repost your own post.'))
				: reply.code(200).send(okResponse({ repostCount: result }));
		},
	);

	// eslint-disable-next-line @typescript-eslint/naming-convention
	fastify.delete<{ Params: { postID: string } }>(
		'/:postID/repost',
		{ preHandler: [fastify.authenticate] },
		async (request, reply) => {
			const { postID } = request.params;

			if (postID.length === 0 || postID.length > 64) {
				return reply.code(400).send(failResponse('malformedPostID', 'Post id is invalid.'));
			}

			const repostCount = await unrepostPost(postID, request.userID!);

			return repostCount === null
				? reply.code(404).send(failResponse('postNotFound', 'Post not found.'))
				: reply.code(200).send(okResponse({ repostCount }));
		},
	);

	// Public like the other listings; two path segments, so it cannot be taken for a post id.
	fastify.get<{
		// eslint-disable-next-line @typescript-eslint/naming-convention
		Params: { userID: string };
		// eslint-disable-next-line @typescript-eslint/naming-convention
		Querystring: { limit?: string; cursor?: string };
	}>('/reposts/:userID', async (request, reply) => {
		const { userID } = request.params;

		if (userID.length === 0 || userID.length > 64) {
			return reply
				.code(400)
				.send(failResponse('malformedAuthorID', 'Author id is missing or too long.'));
		}

		const limit = Math.min(Math.max(Number(request.query.limit) || 30, 1), 50);
		const after = request.query.cursor ? cursorFilter(request.query.cursor) : undefined;

		if (after === null) {
			return reply.code(400).send(failResponse('invalidCursor', 'The cursor is not valid.'));
		}

		const page = await getReposts(
			userID,
			limit,
			options.userServiceUrl,
			await viewerOf(request),
			after,
			await hiddenOf(request),
		);

		return reply.code(200).send(okResponse(page));
	});

	fastify.get<{
		// eslint-disable-next-line @typescript-eslint/naming-convention
		Querystring: { limit?: string; cursor?: string };
	}>('/bookmarks', { preHandler: [fastify.authenticate] }, async (request, reply) => {
		const limit = Math.min(Math.max(Number(request.query.limit) || 30, 1), 50);
		const after = request.query.cursor ? cursorFilter(request.query.cursor) : undefined;

		if (after === null) {
			return reply.code(400).send(failResponse('invalidCursor', 'The cursor is not valid.'));
		}

		const page = await getBookmarks(
			request.userID!,
			limit,
			options.userServiceUrl,
			after,
			await hiddenOf(request),
		);

		return reply.code(200).send(okResponse(page));
	});

	// eslint-disable-next-line @typescript-eslint/naming-convention
	fastify.post<{ Params: { postID: string } }>(
		'/:postID/view',
		{ preHandler: [fastify.authenticate] },
		async (request, reply) => {
			const { postID } = request.params;

			if (postID.length === 0 || postID.length > 64) {
				return reply.code(400).send(failResponse('malformedPostID', 'Post id is invalid.'));
			}

			return (await recordView(postID, request.userID!))
				? reply.code(200).send(okResponse({}))
				: reply.code(404).send(failResponse('postNotFound', 'Post not found.'));
		},
	);

	// Full-text-ish search over the words of the query (see parseSearchQuery). Public, like the feed.
	// eslint-disable-next-line @typescript-eslint/naming-convention
	fastify.get<{ Querystring: { q?: string; limit?: string; cursor?: string } }>(
		'/search',
		async (request, reply) => {
			const search = parseSearchQuery((request.query.q ?? '').trim());

			if (!search) {
				return reply
					.code(400)
					.send(failResponse('invalidQuery', 'Type at least one word or #hashtag.'));
			}

			const limit = Math.min(Math.max(Number(request.query.limit) || 30, 1), 50);
			const after = request.query.cursor ? cursorFilter(request.query.cursor) : undefined;

			if (after === null) {
				return reply
					.code(400)
					.send(failResponse('invalidCursor', 'The cursor is not valid.'));
			}

			const page = await searchPosts(
				search,
				limit,
				options.userServiceUrl,
				await viewerOf(request),
				after,
				await hiddenInLists(request),
			);

			return reply.code(200).send(page);
		},
	);

	// Hashtag hints and the hashtag list of the search page.
	// eslint-disable-next-line @typescript-eslint/naming-convention
	fastify.get<{ Querystring: { q?: string; match?: string; limit?: string } }>(
		'/tags',
		async (request, reply) => {
			const q = normalizeHashtag((request.query.q ?? '').trim());

			if (!q || q.length > SEARCH_QUERY_MAX_LENGTH) {
				return reply.code(200).send({ tags: [] });
			}

			const limit = Math.min(Math.max(Number(request.query.limit) || 8, 1), 30);
			const match = request.query.match === 'contains' ? 'contains' : 'prefix';

			return reply.code(200).send({ tags: await searchTags(q, match, limit) });
		},
	);

	// Two path segments, so it cannot be mistaken for a post id.
	// eslint-disable-next-line @typescript-eslint/naming-convention
	fastify.get<{ Params: { tag: string }; Querystring: { limit?: string; cursor?: string } }>(
		'/hashtag/:tag',
		async (request, reply) => {
			const tag = normalizeHashtag(request.params.tag);

			if (!tag) {
				return reply.code(400).send(failResponse('invalidTag', 'Hashtag is invalid.'));
			}

			const limit = Math.min(Math.max(Number(request.query.limit) || 30, 1), 50);
			const after = request.query.cursor ? cursorFilter(request.query.cursor) : undefined;

			if (after === null) {
				return reply
					.code(400)
					.send(failResponse('invalidCursor', 'The cursor is not valid.'));
			}

			const page = await getPostsByHashtag(
				tag,
				limit,
				options.userServiceUrl,
				await viewerOf(request),
				after,
				await hiddenInLists(request),
			);

			return reply.code(200).send(page);
		},
	);

	// eslint-disable-next-line @typescript-eslint/naming-convention
	fastify.get<{ Querystring: { limit?: string; cursor?: string; scope?: string } }>(
		'/feed',
		async (request, reply) => {
			const limit = Math.min(Math.max(Number(request.query.limit) || 20, 1), 50);
			const after = request.query.cursor ? cursorFilter(request.query.cursor) : undefined;

			if (after === null) {
				return reply
					.code(400)
					.send(failResponse('invalidCursor', 'The cursor is not valid.'));
			}

			let authorIDs: string[] | undefined;

			if (request.query.scope === 'following') {
				await fastify.authenticate(request, reply);

				if (reply.sent) {
					return;
				}

				const ids = await fetchFollowingIDs(
					options.userServiceUrl,
					request.cookies.accessToken!,
				);

				if (!ids) {
					return reply
						.code(502)
						.send(failResponse('followsUnavailable', 'Could not load your follows.'));
				}

				authorIDs = ids;
			}

			const page = await getFeed(
				limit,
				options.userServiceUrl,
				authorIDs,
				request.userID ?? (await viewerOf(request)),
				after,
				await hiddenInLists(request),
			);

			return reply.code(200).send(page);
		},
	);

	fastify.get<{
		// eslint-disable-next-line @typescript-eslint/naming-convention
		Params: { authorID: string };
		// eslint-disable-next-line @typescript-eslint/naming-convention
		Querystring: { limit?: string; kind?: string; cursor?: string };
	}>('/user/:authorID', async (request, reply) => {
		const { authorID } = request.params;

		if (authorID.length === 0 || authorID.length > 64) {
			return reply
				.code(400)
				.send(failResponse('malformedAuthorID', 'Author id is missing or too long.'));
		}

		const { kind = 'posts' } = request.query;

		if (kind !== 'posts' && kind !== 'replies') {
			return reply
				.code(400)
				.send(failResponse('invalidKind', 'kind must be posts or replies.'));
		}

		const limit = Math.min(Math.max(Number(request.query.limit) || 30, 1), 50);
		const after = request.query.cursor ? cursorFilter(request.query.cursor) : undefined;

		if (after === null) {
			return reply.code(400).send(failResponse('invalidCursor', 'The cursor is not valid.'));
		}

		const page = await getPostsByAuthor(
			authorID,
			kind,
			limit,
			options.userServiceUrl,
			await viewerOf(request),
			after,
		);

		return reply.code(200).send(page);
	});
};
