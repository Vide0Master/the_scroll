import type { ComponentType, SVGProps } from 'react';
import { useTranslation } from 'react-i18next';
import {
	ArrowPathRoundedSquareIcon,
	ArrowUpTrayIcon,
	BookmarkIcon,
	ChatBubbleLeftIcon,
	EyeIcon,
	HeartIcon,
} from '@heroicons/react/24/outline';
import type { FeedPost } from '@the-scroll/types';
import { WhorlIcon } from '../../elements/WhorlIcon';
import { PostMenu, type PostMenuItem } from './PostMenu';

const buttonClass =
	'flex items-center gap-1.5 px-2 py-1.5 font-mono text-xs bg-none border-none text-inherit cursor-pointer hover:text-accent pointer-events-auto';
const inertClass = `${buttonClass} cursor-default opacity-60 hover:text-inherit`;

export interface PostActionsProps {
	post: FeedPost;
	isSignedIn: boolean;
	isOwnPost: boolean;
	canModerate: boolean;
	isLiking: boolean;
	onReport: () => void;
	onReply: () => void;
	onLike: () => void;
	onBookmark: () => void;
	onRepost: () => void;
	onShare: () => void;
	/** Set on posts the vector search picked: adds the button that explains why. */
	onMatch?: () => void;
	onEdit: () => void;
	onDelete: () => void;
	onRemove: () => void;
}

type Icon = ComponentType<SVGProps<SVGSVGElement>>;

/**
 * The row under a post: reply, repost, like, save and share as icons with their counts, the view
 * count, and a menu for the rare actions. Names carry the count ("Unlike 1") for screen readers.
 */
export function PostActions({
	post,
	isSignedIn,
	isOwnPost,
	canModerate,
	isLiking,
	onReport,
	onReply,
	onLike,
	onBookmark,
	onRepost,
	onShare,
	onMatch,
	onEdit,
	onDelete,
	onRemove,
}: PostActionsProps) {
	const { t } = useTranslation();

	const action = (entry: {
		name: string;
		icon: Icon;
		label: string;
		count?: number;
		isActive?: boolean;
		isDisabled?: boolean;
		onClick: () => void;
	}) => {
		const { name, label, count = 0, isActive = false, isDisabled = false, onClick } = entry;

		return (
			<button
				type='button'
				data-action={name}
				aria-label={count > 0 ? `${label} ${count}` : label}
				aria-pressed={isActive || undefined}
				title={label}
				disabled={isDisabled}
				onClick={onClick}
				className={`${isDisabled ? inertClass : buttonClass} ${isActive ? 'text-accent' : ''}`}
			>
				<entry.icon
					className='size-[18px]'
					strokeWidth={2.25}
					fill={
						isActive && (name === 'like' || name === 'bookmark')
							? 'currentColor'
							: 'none'
					}
				/>
				{count > 0 && <span>{count}</span>}
			</button>
		);
	};

	const menu: PostMenuItem[] = [
		...(isOwnPost ? [{ name: 'edit', label: t('post.edit'), onSelect: onEdit }] : []),
		...(isSignedIn && !isOwnPost
			? [{ name: 'report', label: t('post.report'), onSelect: onReport }]
			: []),
		...(canModerate ? [{ name: 'remove', label: t('post.remove'), onSelect: onRemove }] : []),
		...(isOwnPost ? [{ name: 'delete', label: t('post.delete'), onSelect: onDelete }] : []),
	];

	return (
		<div className='relative pointer-events-none flex items-center gap-0.5 -mx-2 text-muted'>
			{action({
				name: 'reply',
				icon: ChatBubbleLeftIcon,
				label: t('post.reply'),
				count: post.replyCount,
				onClick: onReply,
			})}
			{/* Not offered on one's own post: there is nothing to share with oneself. */}
			{action({
				name: 'repost',
				icon: ArrowPathRoundedSquareIcon,
				label: t(post.repostedByMe ? 'post.unrepost' : 'post.repost'),
				count: post.repostCount,
				isActive: post.repostedByMe,
				isDisabled: !isSignedIn || isOwnPost,
				onClick: onRepost,
			})}
			{action({
				name: 'like',
				icon: HeartIcon,
				label: t(post.likedByMe ? 'post.unlike' : 'post.like'),
				count: post.likeCount,
				isActive: post.likedByMe,
				isDisabled: !isSignedIn || isLiking,
				onClick: onLike,
			})}
			{isSignedIn &&
				action({
					name: 'bookmark',
					icon: BookmarkIcon,
					label: t(post.bookmarkedByMe ? 'post.unbookmark' : 'post.bookmark'),
					isActive: post.bookmarkedByMe,
					onClick: onBookmark,
				})}
			{action({
				name: 'share',
				icon: ArrowUpTrayIcon,
				label: t('post.share'),
				onClick: onShare,
			})}
			{onMatch &&
				action({
					name: 'match',
					icon: WhorlIcon,
					label: t('post.match'),
					onClick: onMatch,
				})}
			<span
				className='ml-auto flex items-center gap-1.5 px-2 font-mono text-xs'
				title={t('post.views', { count: post.viewCount })}
			>
				<EyeIcon
					className='size-[18px]'
					strokeWidth={2.25}
				/>
				{post.viewCount}
			</span>
			<PostMenu items={menu} />
		</div>
	);
}
