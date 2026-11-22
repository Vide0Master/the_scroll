import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import type { FeedPost } from '@the-scroll/types';
import type { CurrentUser } from '../providers/AuthContext';
import { useToast } from '../providers/ToastContext';
import { useTranslation } from 'react-i18next';
import { api } from './api';
import { trackInteraction } from './interest/track';
import { forgetAllLists } from './useInfiniteList';

/**
 * Likes and bookmarks (optimistic: the count flips at once and is settled by the server's answer, or rolled
 * back with a notice) and views (recorded once the card is on screen, for signed-in readers other
 * than the author; the server ignores the rest too, this only saves the request).
 */
export function usePostReactions(
	post: FeedPost,
	setPost: Dispatch<SetStateAction<FeedPost>>,
	user: CurrentUser | null,
) {
	const { t } = useTranslation();
	const { show } = useToast();
	const [isLiking, setIsLiking] = useState(false);
	const articleRef = useRef<HTMLElement>(null);

	const shouldCountView = !!user && !post.isDeleted && user.userID !== post.authorID;
	const viewedPostID = post.postID;
	const viewedText = post.content;
	const viewedAuthorID = post.authorID;
	const viewerID = user?.userID ?? '';

	useEffect(() => {
		const node = articleRef.current;

		if (!shouldCountView || !node || typeof IntersectionObserver === 'undefined') {
			return;
		}

		const observer = new IntersectionObserver(
			(entries) => {
				if (entries.some((entry) => entry.isIntersecting)) {
					observer.disconnect();
					api.posts.view(viewedPostID).catch(() => undefined);
					void trackInteraction(viewerID, 'view', {
						text: viewedText,
						source: { postID: viewedPostID, authorID: viewedAuthorID, isOwn: false },
					});
				}
			},
			{ threshold: 0.6 },
		);
		observer.observe(node);

		return () => observer.disconnect();
	}, [shouldCountView, viewedPostID, viewedText, viewedAuthorID, viewerID]);

	const toggleLike = async () => {
		if (!user || isLiking) {
			return;
		}

		const wasLiked = post.likedByMe;
		const step = wasLiked ? -1 : 1;
		setIsLiking(true);
		setPost((current) => ({
			...current,
			likedByMe: !wasLiked,
			likeCount: Math.max(0, current.likeCount + step),
		}));

		try {
			const response = await (wasLiked
				? api.posts.unlike(post.postID)
				: api.posts.like(post.postID));

			void trackInteraction(user.userID, wasLiked ? 'unlike' : 'like', {
				text: post.content,
				source: {
					postID: post.postID,
					authorID: post.authorID,
					isOwn: post.authorID === user.userID,
				},
			});

			if (typeof response.likeCount === 'number') {
				const likeCount = response.likeCount;
				setPost((current) => ({ ...current, likeCount }));
			}
		} catch {
			setPost((current) => ({
				...current,
				likedByMe: wasLiked,
				likeCount: Math.max(0, current.likeCount - step),
			}));
			show({ kind: 'error', message: t('toast.likeFailed') });
		} finally {
			setIsLiking(false);
		}
	};

	// Optimistic like the like button: flips at once, rolled back with a notice on failure.
	const toggleBookmark = async () => {
		if (!user) {
			return;
		}

		const was = post.bookmarkedByMe;
		setPost((current) => ({ ...current, bookmarkedByMe: !was }));

		try {
			await (was ? api.posts.unbookmark(post.postID) : api.posts.bookmark(post.postID));
			// The saved list is cached like the others; make it reload when next shown.
			forgetAllLists();
		} catch {
			setPost((current) => ({ ...current, bookmarkedByMe: was }));
			show({ kind: 'error', message: t('toast.bookmarkFailed') });
		}
	};

	const toggleRepost = async () => {
		if (!user || user.userID === post.authorID) {
			return;
		}

		const was = post.repostedByMe;
		setPost((current) => ({
			...current,
			repostedByMe: !was,
			repostCount: Math.max(0, current.repostCount + (was ? -1 : 1)),
		}));

		try {
			const response = await (was
				? api.posts.unrepost(post.postID)
				: api.posts.repost(post.postID));

			if (typeof response.repostCount === 'number') {
				const repostCount = response.repostCount;
				setPost((current) => ({ ...current, repostCount }));
			}

			forgetAllLists();
		} catch {
			setPost((current) => ({
				...current,
				repostedByMe: was,
				repostCount: Math.max(0, current.repostCount + (was ? 1 : -1)),
			}));
			show({ kind: 'error', message: t('toast.repostFailed') });
		}
	};

	return { articleRef, isLiking, toggleLike, toggleBookmark, toggleRepost };
}
