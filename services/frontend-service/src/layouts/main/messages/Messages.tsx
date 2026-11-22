import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { ConversationSummary } from '@the-scroll/types';
import { PageHeader } from '../../../components/layout/PageHeader';
import { Avatar } from '../../../elements/Avatar';
import { useCurrentUser } from '../../../providers/AuthContext';
import { useNotifications } from '../../../providers/NotificationsContext';
import { api } from '../../../scripts/api';
import { messageArrived } from '../../../scripts/events';
import { formatPostDate, useNow } from '../../../scripts/time';

/** The inbox: every conversation, the most recent first; new messages move theirs to the top. */
export default function Messages() {
	const { t, i18n } = useTranslation();
	const now = useNow();
	const { user, isLoading } = useCurrentUser();
	const { setUnreadMessages } = useNotifications();
	const [items, setItems] = useState<ConversationSummary[] | null>(null);
	const [hasError, setHasError] = useState(false);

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
	}, [user, setUnreadMessages]);

	useEffect(
		() =>
			messageArrived.on(({ from, message }) => {
				setItems((current) => [
					{
						with: from,
						lastMessage: message,
						unreadCount:
							(current?.find((item) => item.with.userID === from.userID)
								?.unreadCount ?? 0) + 1,
					},
					...(current ?? []).filter((item) => item.with.userID !== from.userID),
				]);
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
			{hasError && (
				<div className='p-8 text-center text-muted'>{t('messages.loadError')}</div>
			)}
			{items?.length === 0 && (
				<div className='p-8 text-center text-muted'>{t('messages.empty')}</div>
			)}
			{items?.map((item) => (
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
