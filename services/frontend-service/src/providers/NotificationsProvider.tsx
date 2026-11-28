import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type {
	AuthorProfile,
	DirectMessage,
	MessageEvent as ThreadEvent,
	NotificationItem,
} from '@the-scroll/types';
import { api } from '../scripts/api';
import { useTranslation } from 'react-i18next';
import { messageArrived, messageChanged, notificationArrived } from '../scripts/events';
import { describeNotification, notificationPath } from '../scripts/notifications';
import { useToast } from './ToastContext';
import { useCurrentUser } from './AuthContext';
import { notificationsContext } from './NotificationsContext';

/**
 * Holds one live connection (server-sent events) for the signed-in user. The server sends the
 * current unread count when it connects, and again after every automatic reconnect, so a missed
 * event can never leave the counter wrong for long.
 */
// A popular post is liked again and again: one toast per post every ten seconds is enough.
const LIKE_TOAST_GAP_MS = 10 * 1000;
const lastLikeToast = new Map<string, number>();

function isLikeBurst(item: NotificationItem): boolean {
	if (item.type !== 'LIKE' || !item.postID) {
		return false;
	}

	const last = lastLikeToast.get(item.postID) ?? 0;
	const isBurst = Date.now() - last < LIKE_TOAST_GAP_MS;

	if (!isBurst) {
		lastLikeToast.set(item.postID, Date.now());
	}

	return isBurst;
}

export function NotificationsProvider({ children }: { children: ReactNode }) {
	const { user } = useCurrentUser();
	const userID = user?.userID;
	const [unreadCount, setUnreadCount] = useState(0);
	const [unreadMessages, setUnreadMessages] = useState(0);
	const { t } = useTranslation();
	const { show, areEventToastsEnabled } = useToast();
	const markRead = useCallback(async (ids: string[]) => {
		if (ids.length === 0) {
			return;
		}

		// Shown at once; the server's count then settles it.
		setUnreadCount((count) => Math.max(0, count - ids.length));
		const response = await api.notifications.readAll(ids).catch(() => null);

		if (typeof response?.unreadCount === 'number') {
			setUnreadCount(response.unreadCount);
		}
	}, []);

	// Read inside the stream handler, which must not reconnect when these change.
	const live = useRef({ t, show, areEventToastsEnabled, markRead });

	useEffect(() => {
		live.current = { t, show, areEventToastsEnabled, markRead };
	});

	useEffect(() => {
		if (!userID) {
			return;
		}

		const source = new EventSource('/api/notifications/stream');

		source.addEventListener('unread', (event) => {
			const data = JSON.parse((event as MessageEvent).data) as {
				unreadCount: number;
				unreadMessages?: number;
			};

			setUnreadCount(data.unreadCount);
			setUnreadMessages(data.unreadMessages ?? 0);
		});
		source.addEventListener('message', (event) => {
			const incoming = JSON.parse((event as MessageEvent).data) as {
				from: AuthorProfile;
				message: DirectMessage;
			};
			const path = `/messages/${incoming.from.userName}`;
			const isOpen = window.location.pathname.toLowerCase() === path.toLowerCase();

			// An open thread reads it itself and answers with the true count.
			if (!isOpen) {
				setUnreadMessages((count) => count + 1);
			}

			messageArrived.emit(incoming);
			// This client has it: the sender's bubble can show "delivered".
			void api.messages.delivered([incoming.message.id]).catch(() => undefined);

			if (!isOpen && live.current.areEventToastsEnabled) {
				live.current.show({
					kind: 'event',
					message: live.current.t('messages.toast', {
						name: incoming.from.visibleName || incoming.from.userName,
					}),
					to: path,
				});
			}
		});
		// Edits, deletes, delivery marks and typing signals of a thread; open pages react to them.
		for (const name of ['edited', 'deleted', 'delivered', 'typing']) {
			source.addEventListener(`message-${name}`, (event) => {
				messageChanged.emit(JSON.parse((event as MessageEvent).data) as ThreadEvent);
			});
		}
		source.addEventListener('notification', (event) => {
			const item = JSON.parse((event as MessageEvent).data) as NotificationItem;

			setUnreadCount((count) => count + 1);
			notificationArrived.emit(item);

			// The notifications page adds it to its list itself; anywhere else a toast announces it.
			if (
				live.current.areEventToastsEnabled &&
				window.location.pathname !== '/notifications' &&
				!isLikeBurst(item)
			) {
				live.current.show({
					kind: 'event',
					message: describeNotification(live.current.t, item),
					to: notificationPath(item),
					// Opening it from the toast counts as reading it.
					onOpen: () => void live.current.markRead([item.id]),
				});
			}
		});

		return () => source.close();
	}, [userID]);

	const markAllRead = useCallback(async () => {
		setUnreadCount(0);
		await api.notifications.readAll().catch(() => undefined);
	}, []);

	return (
		<notificationsContext.Provider
			value={{
				unreadCount: userID ? unreadCount : 0,
				unreadMessages: userID ? unreadMessages : 0,
				setUnreadMessages,
				markAllRead,
				markRead,
			}}
		>
			{children}
		</notificationsContext.Provider>
	);
}
