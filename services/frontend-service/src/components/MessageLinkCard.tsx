import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { FeedPost, UserProfile } from '@the-scroll/types';
import { Avatar } from '../elements/Avatar';
import { api } from '../scripts/api';
import type { InternalLink } from '../scripts/messageLinks';
import { hashtagPath, postPath, profilePath } from '../scripts/routes';
import { searchPath } from '../scripts/search';

type Loaded =
	| { kind: 'post'; post: FeedPost }
	| { kind: 'profile'; user: UserProfile }
	| { kind: 'hashtag'; count: number }
	| { kind: 'search' };

const hrefOf = (link: InternalLink): string => {
	switch (link.kind) {
		case 'post':
			return postPath(link.postID);
		case 'profile':
			return profilePath(link.userName);
		case 'hashtag':
			return hashtagPath(link.tag);
		case 'search':
			return searchPath(link.query);
	}
};

/** Loads what a link points to with the viewer's own session, so blocks and removals apply to them. */
async function load(link: InternalLink): Promise<Loaded | null> {
	switch (link.kind) {
		case 'post': {
			const { post } = await api.posts.getById(link.postID);
			return post && !post.isDeleted ? { kind: 'post', post } : null;
		}
		case 'profile': {
			const { userData } = await api.users.getByUsername(link.userName);
			return userData ? { kind: 'profile', user: userData } : null;
		}
		case 'hashtag': {
			const { tags } = await api.posts.tags(link.tag, 'prefix', 10);
			const found = tags.find((entry) => entry.tag.toLowerCase() === link.tag);
			return found ? { kind: 'hashtag', count: found.count } : null;
		}
		case 'search':
			return { kind: 'search' };
	}
}

/**
 * The card a message shows when its whole text is a link into the site. Anything that cannot be
 * loaded (deleted, blocked, unknown) falls back to the plain link, so a message is never empty.
 */
export function MessageLinkCard({ link, text }: { link: InternalLink; text: string }) {
	const { t } = useTranslation();
	const [loaded, setLoaded] = useState<Loaded | null | undefined>(undefined);

	useEffect(() => {
		let isActive = true;

		load(link)
			.then((result) => isActive && setLoaded(result))
			.catch(() => isActive && setLoaded(null));

		return () => {
			isActive = false;
		};
	}, [link]);

	const href = hrefOf(link);

	if (!loaded) {
		return (
			<Link
				to={href}
				className='underline break-all'
			>
				{text}
			</Link>
		);
	}

	const label = 'font-mono text-[10px] uppercase tracking-wide text-muted';

	return (
		<Link
			to={href}
			className='block min-w-56 border border-line p-2 hover:bg-hover'
		>
			{loaded.kind === 'post' && (
				<>
					<div className={label}>
						{t('messages.card.post')} ·{' '}
						{loaded.post.author?.visibleName || loaded.post.author?.userName}
					</div>
					<div className='line-clamp-3 whitespace-pre-wrap break-words'>
						{loaded.post.content}
					</div>
					{loaded.post.media.length > 0 && (
						<div className={label}>
							{t('messages.card.media', { count: loaded.post.media.length })}
						</div>
					)}
				</>
			)}
			{loaded.kind === 'profile' && (
				<div className='flex items-center gap-2'>
					<Avatar
						name={loaded.user.visibleName || loaded.user.userName}
						src={loaded.user.avatarUrl}
						size='md'
					/>
					<div className='min-w-0'>
						<div className='truncate'>
							{loaded.user.visibleName || loaded.user.userName}
						</div>
						<div className={label}>@{loaded.user.userName}</div>
					</div>
				</div>
			)}
			{loaded.kind === 'hashtag' && (
				<>
					<div className={label}>{t('messages.card.hashtag')}</div>
					<div>#{link.kind === 'hashtag' ? link.tag : ''}</div>
					<div className={label}>{t('messages.card.posts', { count: loaded.count })}</div>
				</>
			)}
			{loaded.kind === 'search' && (
				<>
					<div className={label}>{t('messages.card.search')}</div>
					<div className='break-words'>{link.kind === 'search' ? link.query : ''}</div>
				</>
			)}
			<div className={`${label} mt-1`}>[{t('messages.card.open')}]</div>
		</Link>
	);
}
