import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { MESSAGE_MAX_LENGTH, type AuthorProfile, type DirectMessage } from '@the-scroll/types';
import { PageHeader } from '../../../components/layout/PageHeader';
import { Button } from '../../../elements/Button';
import { useCurrentUser } from '../../../providers/AuthContext';
import { useNotifications } from '../../../providers/NotificationsContext';
import { api, getApiError } from '../../../scripts/api';
import { messageArrived } from '../../../scripts/events';
import { formatFull } from '../../../scripts/time';

/** Keyed by name, so going from one thread to another starts from a clean state. */
export default function Conversation() {
	const { userName = '' } = useParams<{ userName: string }>();

	return (
		<Thread
			key={userName}
			userName={userName}
		/>
	);
}

/** One thread: the newest messages (older ones on request), a box to answer, live new ones. */
function Thread({ userName }: { userName: string }) {
	const { t, i18n } = useTranslation();
	const navigate = useNavigate();
	const { user } = useCurrentUser();
	const { setUnreadMessages } = useNotifications();
	const [person, setPerson] = useState<AuthorProfile | null>(null);
	const [messages, setMessages] = useState<DirectMessage[]>([]);
	const [nextCursor, setNextCursor] = useState<string | undefined>();
	const [text, setText] = useState('');
	const [error, setError] = useState<string | null>(null);
	const [isMissing, setIsMissing] = useState(false);
	const endRef = useRef<HTMLDivElement>(null);

	const markRead = useCallback(
		() =>
			api.messages
				.read(userName)
				.then((response) => {
					if (typeof response.unreadCount === 'number') {
						setUnreadMessages(response.unreadCount);
					}
				})
				.catch(() => undefined),
		[userName, setUnreadMessages],
	);

	useEffect(() => {
		if (!user) {
			return;
		}

		let isActive = true;

		api.messages
			.thread(userName)
			.then((response) => {
				if (!isActive) {
					return;
				}

				setPerson(response.with ?? null);
				setMessages(response.messages ?? []);
				setNextCursor(response.nextCursor);
				void markRead();
			})
			.catch(() => isActive && setIsMissing(true));

		return () => {
			isActive = false;
		};
	}, [user, userName, markRead]);

	useEffect(
		() =>
			messageArrived.on(({ from, message }) => {
				if (from.userName.toLowerCase() === userName.toLowerCase()) {
					setMessages((current) => [...current, message]);
					void markRead();
				}
			}),
		[userName, markRead],
	);

	useEffect(() => {
		endRef.current?.scrollIntoView({ block: 'end' });
	}, [messages.length]);

	const loadOlder = async () => {
		const response = await api.messages.thread(userName, nextCursor).catch(() => null);

		if (response) {
			setMessages((current) => [...(response.messages ?? []), ...current]);
			setNextCursor(response.nextCursor);
		}
	};

	const send = async (event: FormEvent) => {
		event.preventDefault();
		const content = text.trim();

		if (!content) {
			return;
		}

		setError(null);

		try {
			const response = await api.messages.send(userName, content);

			if (response.message) {
				const sent = response.message;
				setMessages((current) => [...current, sent]);
				setText('');
			}
		} catch (failure) {
			const code = getApiError(failure).code;
			setError(
				code === 'blocked'
					? t('messages.blocked')
					: code === 'tooManyAttempts'
						? t('messages.tooMany')
						: t('messages.sendError'),
			);
		}
	};

	return (
		<>
			<PageHeader
				title={person ? person.visibleName || person.userName : userName}
				onBack={() => navigate('/messages')}
			/>
			{isMissing && <div className='p-8 text-center text-muted'>{t('messages.noUser')}</div>}
			{nextCursor && (
				<button
					type='button'
					onClick={() => void loadOlder()}
					className='w-full p-2 font-mono text-xs lowercase text-muted hover:underline bg-none border-none'
				>
					[{t('messages.older')}]
				</button>
			)}
			<div className='flex flex-col gap-2 p-4'>
				{messages.map((message) => {
					const isMine = message.senderID === user?.userID;

					return (
						<div
							key={message.id}
							className={`max-w-[80%] border border-line px-3 py-2 ${isMine ? 'self-end' : 'self-start'}`}
						>
							<div className='whitespace-pre-wrap break-words'>{message.content}</div>
							<div className='mt-1 font-mono text-[10px] uppercase text-muted'>
								{formatFull(message.createdAt, i18n.language)}
								{isMine && message.isRead ? ` · ${t('messages.read')}` : ''}
							</div>
						</div>
					);
				})}
				<div ref={endRef} />
			</div>
			{!isMissing && (
				<form
					onSubmit={(event) => void send(event)}
					className='sticky bottom-0 flex gap-2 p-4 border-t border-line bg-surface'
				>
					<textarea
						value={text}
						onChange={(event) => setText(event.target.value)}
						onKeyDown={(event) => {
							if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
								void send(event);
							}
						}}
						maxLength={MESSAGE_MAX_LENGTH}
						rows={2}
						aria-label={t('messages.placeholder')}
						placeholder={t('messages.placeholder')}
						className='flex-1 border border-line bg-surface p-2 resize-none'
					/>
					<Button
						type='submit'
						disabled={!text.trim()}
					>
						{t('messages.send')}
					</Button>
				</form>
			)}
			{error && <div className='px-4 pb-4 text-sm text-red-500'>{error}</div>}
		</>
	);
}
