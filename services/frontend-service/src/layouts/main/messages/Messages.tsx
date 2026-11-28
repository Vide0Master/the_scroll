import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { ConversationSummary, MessageSearchHit } from '@the-scroll/types';
import { PageHeader } from '../../../components/layout/PageHeader';
import { Avatar } from '../../../elements/Avatar';
import { useCurrentUser } from '../../../providers/AuthContext';
import { useNotifications } from '../../../providers/NotificationsContext';
import { api } from '../../../scripts/api';
import { messageArrived, messageChanged } from '../../../scripts/events';
import { formatPostDate, useNow } from '../../../scripts/time';

/** The inbox: every conversation, the most recent first; new messages move theirs to the top. */
export default function Messages() {
	const { t, i18n } = useTranslation();
	const now = useNow();
	const { user, isLoading } = useCurrentUser();
	const { setUnreadMessages } = useNotifications();
	const [items, setItems] = useState<ConversationSummary[] | null>(null);
	const [hasError, setHasError] = useState(false);
	const [query, setQuery] = useState('');
	const [hits, setHits] = useState<MessageSearchHit[] | null>(null);
	const [reloadKey, setReloadKey] = useState(0);

	// The server searches only the viewer's own conversations; wait for a pause in typing.
	useEffect(() => {
		const words = query.trim();

		if (!words) {
			return;
		}

		let isActive = true;
		const timer = setTimeout(() => {
			api.messages
				.search(words)
				.then((response) => isActive && setHits(response.hits ?? []))
				.catch(() => isActive && setHits([]));
		}, 300);

		return () => {
			isActive = false;
			clearTimeout(timer);
		};
	}, [query]);

	useEffect(() => {
		if (!user) {
			return;
		}

		let isActive = true;

		api.messages
			.list()
			.then((response) => {
				if (isActive) {
					setItems(response.conversations ?? []);
					setUnreadMessages(response.unreadCount ?? 0);
				}
			})
			.catch(() => isActive && setHasError(true));

		return () => {
			isActive = false;
		};
	}, [user, setUnreadMessages, reloadKey]);

	// A delete or an edit changes the preview line, so the list is read again.
	useEffect(
		() =>
			messageChanged.on((change) => {
				if (change.event === 'edited' || change.event === 'deleted') {
					setReloadKey((key) => key + 1);
				}
			}),
		[],
	);

	useEffect(
		() =>
			messageArrived.on(({ from, message }) => {
				setItems((current) => {
					const next = [
						{
							with: from,
							lastMessage: message,
							unreadCount:
								(current?.find((item) => item.with.userID === from.userID)
									?.unreadCount ?? 0) + 1,
						},
						...(current ?? []).filter((item) => item.with.userID !== from.userID),
					];

					// The platform account stays pinned at the top.
					return [
						...next.filter((item) => item.with.isSystem),
						...next.filter((item) => !item.with.isSystem),
					];
				});
			}),
		[],
	);

	if (!isLoading && !user) {
		return (
			<>
				<PageHeader title={t('messages.title')} />
				<div className='p-8 text-center text-muted'>{t('messages.loginRequired')}</div>
			</>
		);
	}

	return (
		<>
			<PageHeader title={t('messages.title')} />
			<div className='p-4 border-b border-line'>
				<input
					type='search'
					value={query}
					onChange={(event) => {
						setQuery(event.target.value);
						setHits(null);
					}}
					maxLength={100}
					aria-label={t('messages.search')}
					placeholder={t('messages.search')}
					className='w-full border border-line bg-surface p-2'
				/>
			</div>
			{query.trim() && hits?.length === 0 && (
				<div className='p-8 text-center text-muted'>{t('messages.searchEmpty')}</div>
			)}
			{query.trim() &&
				hits?.map((hit) => (
					<Link
						key={hit.message.id}
						to={`/messages/${hit.with.userName}`}
						className='flex items-center gap-3 p-4 border-b border-line hover:bg-hover'
					>
						<Avatar
							name={hit.with.visibleName || hit.with.userName}
							src={hit.with.avatarUrl}
							size='md'
						/>
						<div className='min-w-0 flex-1'>
							<div className='flex justify-between gap-2 font-mono text-xs uppercase'>
								<span className='truncate'>
									{hit.with.visibleName || hit.with.userName}
								</span>
								<span className='text-muted shrink-0'>
									{formatPostDate(hit.message.createdAt, i18n.language, now)}
								</span>
							</div>
							<div className='truncate text-sm text-muted'>{hit.message.content}</div>
						</div>
					</Link>
				))}
			{hasError && (
				<div className='p-8 text-center text-muted'>{t('messages.loadError')}</div>
			)}
			{!query.trim() && items?.length === 0 && (
				<div className='p-8 text-center text-muted'>{t('messages.empty')}</div>
			)}
			{!query.trim() &&
				items?.map((item) => (
					<Link
						key={item.with.userID}
						to={`/messages/${item.with.userName}`}
						className={`flex items-center gap-3 p-4 border-b border-line hover:bg-hover ${item.unreadCount > 0 ? 'bg-hover' : ''}`}
					>
						<Avatar
							name={item.with.visibleName || item.with.userName}
							src={item.with.avatarUrl}
							size='md'
						/>
						<div className='min-w-0 flex-1'>
							<div className='flex justify-between gap-2 font-mono text-xs uppercase'>
								<span className='truncate'>
									{item.with.visibleName || item.with.userName}
								</span>
								<span className='text-muted shrink-0'>
									{formatPostDate(item.lastMessage.createdAt, i18n.language, now)}
								</span>
							</div>
							<div className='truncate text-sm text-muted'>
								{item.lastMessage.senderID === user?.userID
									? `${t('messages.you')} `
									: ''}
								{item.lastMessage.content}
							</div>
						</div>
						{item.unreadCount > 0 && (
							<span className='min-w-4 h-4 px-1 bg-red-600 text-white font-mono text-[10px] font-bold leading-4 text-center'>
								{item.unreadCount}
							</span>
						)}
					</Link>
				))}
		</>
	);
}
