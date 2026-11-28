import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
	MESSAGE_MAX_LENGTH,
	MESSAGE_REPORT_REASON_MAX_LENGTH,
	type AuthorProfile,
	type DirectMessage,
} from '@the-scroll/types';
import { MessageLinkCard } from '../../../components/MessageLinkCard';
import { PageHeader } from '../../../components/layout/PageHeader';
import { Popup } from '../../../components/Popup';
import { Button } from '../../../elements/Button';
import { useCurrentUser } from '../../../providers/AuthContext';
import { useNotifications } from '../../../providers/NotificationsContext';
import { api, getApiError } from '../../../scripts/api';
import { messageArrived, messageChanged } from '../../../scripts/events';
import { parseInternalLink } from '../../../scripts/messageLinks';
import { useToast } from '../../../providers/ToastContext';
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
	const [editingID, setEditingID] = useState<string | null>(null);
	const [draft, setDraft] = useState('');
	const [deletingID, setDeletingID] = useState<string | null>(null);
	const [reportingID, setReportingID] = useState<string | null>(null);
	const [reportReason, setReportReason] = useState('');
	const [isTyping, setIsTyping] = useState(false);
	const { show } = useToast();
	const endRef = useRef<HTMLDivElement>(null);
	const lastTypingSent = useRef(0);
	const typingTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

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

	// Edits, deletes, delivery marks and typing signals of this thread, from either side.
	useEffect(
		() =>
			messageChanged.on((change) => {
				if (!person) {
					return;
				}

				if (change.event === 'typing') {
					if (change.from.userID === person.userID) {
						setIsTyping(true);
						clearTimeout(typingTimer.current);
						typingTimer.current = setTimeout(() => setIsTyping(false), 4000);
					}

					return;
				}

				if (change.withUserID !== person.userID) {
					return;
				}

				if (change.event === 'edited') {
					setMessages((current) =>
						current.map((m) => (m.id === change.message.id ? change.message : m)),
					);
				} else if (change.event === 'deleted') {
					setMessages((current) => current.filter((m) => m.id !== change.messageID));
				} else {
					setMessages((current) =>
						current.map((m) =>
							change.messageIDs.includes(m.id) ? { ...m, isDelivered: true } : m,
						),
					);
				}
			}),
		[person],
	);

	// A message that arrives means they stopped typing.
	useEffect(
		() =>
			messageArrived.on(() => {
				setIsTyping(false);
			}),
		[],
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

	/** At most one signal every three seconds while the box changes. */
	const signalTyping = () => {
		if (Date.now() - lastTypingSent.current > 3000) {
			lastTypingSent.current = Date.now();
			void api.messages.typing(userName).catch(() => undefined);
		}
	};

	const saveEdit = async () => {
		const content = draft.trim();

		if (!editingID || !content) {
			return;
		}

		try {
			const response = await api.messages.edit(editingID, content);

			if (response.message) {
				const edited = response.message;
				setMessages((current) => current.map((m) => (m.id === edited.id ? edited : m)));
			}

			setEditingID(null);
		} catch {
			show({ kind: 'error', message: t('messages.editError') });
		}
	};

	const remove = async (id: string) => {
		setDeletingID(null);

		try {
			await api.messages.remove(id);
			setMessages((current) => current.filter((m) => m.id !== id));
		} catch {
			show({ kind: 'error', message: t('messages.deleteError') });
		}
	};

	const report = async () => {
		if (!reportingID) {
			return;
		}

		try {
			await api.messages.report(reportingID, reportReason.trim() || undefined);
			show({ kind: 'success', message: t('messages.reported') });
		} catch (failure) {
			show({
				kind: 'error',
				message:
					getApiError(failure).code === 'alreadyReported'
						? t('messages.alreadyReported')
						: t('messages.reportError'),
			});
		}

		setReportingID(null);
		setReportReason('');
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
					const link = parseInternalLink(message.content, window.location.origin);
					const mark = !isMine
						? ''
						: message.isRead
							? t('messages.read')
							: message.isDelivered
								? t('messages.delivered')
								: t('messages.sent');
					const action =
						'font-mono text-[10px] lowercase text-muted hover:underline bg-none border-none p-0';

					return (
						<div
							key={message.id}
							className={`max-w-[80%] border border-line px-3 py-2 ${isMine ? 'self-end' : 'self-start'}`}
						>
							{editingID === message.id ? (
								<div className='flex flex-col gap-2'>
									<textarea
										value={draft}
										onChange={(event) => setDraft(event.target.value)}
										onKeyDown={(event) => {
											if (event.key === 'Escape') {
												setEditingID(null);
											} else if (
												event.key === 'Enter' &&
												(event.ctrlKey || event.metaKey)
											) {
												void saveEdit();
											}
										}}
										maxLength={MESSAGE_MAX_LENGTH}
										rows={3}
										ref={(element) => element?.focus()}
										aria-label={t('messages.edit')}
										className='w-full border border-line bg-surface p-2 resize-none'
									/>
									<div className='flex gap-3'>
										<button
											type='button'
											onClick={() => void saveEdit()}
											disabled={!draft.trim()}
											className={action}
										>
											[{t('messages.save')}]
										</button>
										<button
											type='button'
											onClick={() => setEditingID(null)}
											className={action}
										>
											[{t('messages.cancel')}]
										</button>
									</div>
								</div>
							) : link ? (
								<MessageLinkCard
									link={link}
									text={message.content}
								/>
							) : (
								<div className='whitespace-pre-wrap break-words'>
									{message.content}
								</div>
							)}
							<div className='mt-1 flex flex-wrap items-center gap-x-3 font-mono text-[10px] uppercase text-muted'>
								<span>
									{formatFull(message.createdAt, i18n.language)}
									{message.editedAt ? ` · ${t('messages.edited')}` : ''}
									{mark ? ` · ${mark}` : ''}
								</span>
								{editingID !== message.id && !message.isSystem && isMine && (
									<>
										<button
											type='button'
											className={action}
											onClick={() => {
												setEditingID(message.id);
												setDraft(message.content);
											}}
										>
											[{t('messages.edit')}]
										</button>
										{deletingID === message.id ? (
											<button
												type='button'
												className={`${action} text-red-500`}
												onClick={() => void remove(message.id)}
											>
												[{t('messages.confirmDelete')}]
											</button>
										) : (
											<button
												type='button'
												className={action}
												onClick={() => setDeletingID(message.id)}
											>
												[{t('messages.delete')}]
											</button>
										)}
									</>
								)}
								{!isMine && !message.isSystem && (
									<button
										type='button'
										className={action}
										onClick={() => setReportingID(message.id)}
									>
										[{t('messages.report')}]
									</button>
								)}
							</div>
						</div>
					);
				})}
				<div ref={endRef} />
			</div>
			{isTyping && (
				<div className='px-4 pb-2 font-mono text-xs text-muted'>{t('messages.typing')}</div>
			)}
			{person?.isSystem && (
				<div className='p-4 border-t border-line text-sm text-muted'>
					{t('messages.systemNoReply')}
				</div>
			)}
			{!isMissing && !person?.isSystem && (
				<form
					onSubmit={(event) => void send(event)}
					className='sticky bottom-0 flex gap-2 p-4 border-t border-line bg-surface'
				>
					<textarea
						value={text}
						onChange={(event) => {
							setText(event.target.value);
							signalTyping();
						}}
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
			{!isMissing && !person?.isSystem && (
				<div className='px-4 pb-4 text-xs text-muted'>{t('messages.noEncryption')}</div>
			)}
			{error && <div className='px-4 pb-4 text-sm text-red-500'>{error}</div>}
			<Popup
				isOpen={reportingID !== null}
				onClose={() => setReportingID(null)}
				title={t('messages.reportTitle')}
				footer={
					<Button
						type='button'
						onClick={() => void report()}
					>
						{t('messages.report')}
					</Button>
				}
			>
				<p className='text-sm text-muted'>{t('messages.reportHint')}</p>
				<textarea
					value={reportReason}
					onChange={(event) => setReportReason(event.target.value)}
					maxLength={MESSAGE_REPORT_REASON_MAX_LENGTH}
					rows={3}
					aria-label={t('messages.reportReason')}
					placeholder={t('messages.reportReason')}
					className='w-full mt-2 border border-line bg-surface p-2 resize-none'
				/>
			</Popup>
		</>
	);
}
