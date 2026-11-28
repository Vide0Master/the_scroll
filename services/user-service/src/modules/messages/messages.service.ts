import { escapeLike } from '@the-scroll/backend-core';
import type {
	AuthorProfile,
	ConversationSummary,
	DirectMessage,
	MessageEvent,
	MessageReportItem,
	MessageSearchHit,
} from '@the-scroll/types';
import { hub, messageChannel } from '../../lib/realtime';
import { prisma } from '../../lib/prisma';
import { isBlockedEitherWay } from '../blocks/blocks.service';

const THREAD_PAGE = 50;
const INBOX_LIMIT = 100;
const REPORT_CONTEXT = 5;
const SEARCH_LIMIT = 30;
const authorSelect = {
	userID: true,
	userName: true,
	visibleName: true,
	avatarUrl: true,
	isSystem: true,
} as const;

interface MessageRow {
	id: string;
	senderID: string;
	content: string;
	createdAt: Date;
	deliveredAt: Date | null;
	readAt: Date | null;
	editedAt: Date | null;
	kind: 'TEXT' | 'SYSTEM';
}

const toMessage = (row: MessageRow): DirectMessage => ({
	id: row.id,
	senderID: row.senderID,
	content: row.content,
	createdAt: row.createdAt.toISOString(),
	isDelivered: row.deliveredAt !== null || row.readAt !== null,
	isRead: row.readAt !== null,
	editedAt: row.editedAt?.toISOString(),
	isSystem: row.kind === 'SYSTEM' ? true : undefined,
});

/** Pushes a live event to one person's stream; `withUserID` is who the thread is with, from their side. */
const emitTo = (
	userID: string,
	event: MessageEvent | { from: AuthorProfile; message: DirectMessage },
) => hub.publish(messageChannel(userID), event);

/** The smaller id is always `userAID`, so either side finds the same conversation. */
const pairOf = (x: string, y: string) => (x < y ? { a: x, b: y } : { a: y, b: x });

async function findPerson(userName: string) {
	return prisma.user.findFirst({
		where: { userName: { equals: userName, mode: 'insensitive' }, bannedAt: null },
		select: authorSelect,
	});
}

export type SendResult =
	{ message: DirectMessage } | { error: 'notFound' | 'self' | 'blocked' | 'system' };

/** Stores a message and pushes it to the recipient's live stream. */
export async function sendMessage(
	senderID: string,
	userName: string,
	content: string,
): Promise<SendResult> {
	const person = await findPerson(userName);

	if (!person) {
		return { error: 'notFound' };
	}

	if (person.userID === senderID) {
		return { error: 'self' };
	}

	// Whatever the client does, nobody answers the platform account.
	if (person.isSystem) {
		return { error: 'system' };
	}

	if (await isBlockedEitherWay(senderID, person.userID)) {
		return { error: 'blocked' };
	}

	const { a, b } = pairOf(senderID, person.userID);
	const conversation = await prisma.conversation.upsert({
		// eslint-disable-next-line @typescript-eslint/naming-convention
		where: { userAID_userBID: { userAID: a, userBID: b } },
		create: { userAID: a, userBID: b },
		update: {},
		select: { id: true },
	});
	const row = await prisma.message.create({
		data: { conversationID: conversation.id, senderID, content },
	});
	await prisma.conversation.update({
		where: { id: conversation.id },
		data: { lastMessageAt: row.createdAt },
	});

	const message = toMessage(row);
	const sender = await prisma.user.findUnique({
		where: { userID: senderID },
		select: authorSelect,
	});
	await emitTo(person.userID, { from: sender!, message });

	return { message };
}

/** The newest messages with one account, oldest first; `before` (an ISO time) pages back. */
export async function getThread(viewerID: string, userName: string, before?: string) {
	const person = await findPerson(userName);

	if (!person) {
		return null;
	}

	const { a, b } = pairOf(viewerID, person.userID);
	const conversation = await prisma.conversation.findUnique({
		// eslint-disable-next-line @typescript-eslint/naming-convention
		where: { userAID_userBID: { userAID: a, userBID: b } },
		select: { id: true },
	});

	if (!conversation) {
		return { with: person as AuthorProfile, messages: [] as DirectMessage[] };
	}

	// Opening the thread means this client has everything the other person sent.
	await markDelivered(viewerID, person.userID, { conversationID: conversation.id });

	const rows = await prisma.message.findMany({
		where: {
			conversationID: conversation.id,
			...(before ? { createdAt: { lt: new Date(before) } } : {}),
		},
		orderBy: { createdAt: 'desc' },
		take: THREAD_PAGE + 1,
	});
	const page = rows.slice(0, THREAD_PAGE);

	return {
		with: person as AuthorProfile,
		messages: page.reverse().map(toMessage),
		nextCursor: rows.length > THREAD_PAGE ? page[0].createdAt.toISOString() : undefined,
	};
}

/** Everything the viewer has not opened yet, over all conversations. */
export async function countUnreadMessages(viewerID: string): Promise<number> {
	return prisma.message.count({
		where: {
			readAt: null,
			senderID: { not: viewerID },
			// eslint-disable-next-line @typescript-eslint/naming-convention
			conversation: { OR: [{ userAID: viewerID }, { userBID: viewerID }] },
		},
	});
}

/** Marks what the other person sent in this thread as read; answers the new total. */
export async function markThreadRead(viewerID: string, userName: string): Promise<number | null> {
	const person = await findPerson(userName);

	if (!person) {
		return null;
	}

	const { a, b } = pairOf(viewerID, person.userID);
	await prisma.message.updateMany({
		where: {
			readAt: null,
			senderID: person.userID,
			conversation: { userAID: a, userBID: b },
		},
		data: { readAt: new Date(), deliveredAt: new Date() },
	});

	return countUnreadMessages(viewerID);
}

/** The inbox: conversations with the newest message, most recent first. */
export async function listConversations(viewerID: string): Promise<ConversationSummary[]> {
	const rows = await prisma.conversation.findMany({
		// eslint-disable-next-line @typescript-eslint/naming-convention
		where: { OR: [{ userAID: viewerID }, { userBID: viewerID }] },
		orderBy: { lastMessageAt: 'desc' },
		take: INBOX_LIMIT,
		include: {
			userA: { select: authorSelect },
			userB: { select: authorSelect },
			messages: { orderBy: { createdAt: 'desc' }, take: 1 },
		},
	});
	const unread = await prisma.message.groupBy({
		by: ['conversationID'],
		where: {
			readAt: null,
			senderID: { not: viewerID },
			conversationID: { in: rows.map((row) => row.id) },
		},
		// eslint-disable-next-line @typescript-eslint/naming-convention
		_count: { _all: true },
	});
	const unreadBy = new Map(unread.map((row) => [row.conversationID, row._count._all]));

	const inbox = rows.flatMap((row) =>
		row.messages.length === 0
			? []
			: [
					{
						with: row.userAID === viewerID ? row.userB : row.userA,
						lastMessage: toMessage(row.messages[0]),
						unreadCount: unreadBy.get(row.id) ?? 0,
					},
				],
	);

	// The platform account stays at the top, whatever the time of its last message.
	return [
		...inbox.filter((item) => item.with.isSystem),
		...inbox.filter((item) => !item.with.isSystem),
	];
}

/** Marks messages the viewer received as delivered and tells their senders. */
async function markDelivered(
	viewerID: string,
	otherID: string,
	scope: { conversationID: string } | { ids: string[] },
) {
	const where = {
		senderID: otherID,
		deliveredAt: null,
		readAt: null,
		...('ids' in scope ? { id: { in: scope.ids } } : { conversationID: scope.conversationID }),
	};
	const rows = await prisma.message.findMany({ where, select: { id: true } });

	if (rows.length === 0) {
		return;
	}

	await prisma.message.updateMany({
		where: { id: { in: rows.map((row) => row.id) } },
		data: { deliveredAt: new Date() },
	});
	await emitTo(otherID, {
		event: 'delivered',
		withUserID: viewerID,
		messageIDs: rows.map((row) => row.id),
	});
}

/** The recipient's client reports it got these (a live message arrived); ids of other threads are ignored. */
export async function confirmDelivered(viewerID: string, ids: string[]) {
	const rows = await prisma.message.findMany({
		where: {
			id: { in: ids },
			senderID: { not: viewerID },
			// eslint-disable-next-line @typescript-eslint/naming-convention
			conversation: { OR: [{ userAID: viewerID }, { userBID: viewerID }] },
		},
		select: { id: true, senderID: true },
	});

	for (const senderID of new Set(rows.map((row) => row.senderID))) {
		await markDelivered(viewerID, senderID, {
			ids: rows.filter((row) => row.senderID === senderID).map((row) => row.id),
		});
	}
}

export type ChangeMessageResult<T = object> =
	({ ok: true } & T) | { ok: false; reason: 'notFound' };

/** The two people of a message's thread, or null when the viewer is not part of it. */
async function ownMessage(viewerID: string, messageID: string) {
	const row = await prisma.message.findFirst({
		where: { id: messageID, senderID: viewerID, kind: 'TEXT' },
		include: { conversation: { select: { userAID: true, userBID: true } } },
	});

	if (!row) {
		return null;
	}

	const otherID =
		row.conversation.userAID === viewerID ? row.conversation.userBID : row.conversation.userAID;
	return { row, otherID };
}

/** The author changes the text; both people's streams hear about it. */
export async function editMessage(
	viewerID: string,
	messageID: string,
	content: string,
): Promise<ChangeMessageResult<{ message: DirectMessage }>> {
	const own = await ownMessage(viewerID, messageID);

	if (!own) {
		return { ok: false, reason: 'notFound' };
	}

	const row = await prisma.message.update({
		where: { id: messageID },
		data: { content, editedAt: new Date() },
	});
	const message = toMessage(row);

	await emitTo(own.otherID, { event: 'edited', withUserID: viewerID, message });
	await emitTo(viewerID, { event: 'edited', withUserID: own.otherID, message });

	return { ok: true, message };
}

/** Deletes a message for both people, without a trace (reports keep their own copy). */
export async function deleteMessage(
	viewerID: string,
	messageID: string,
): Promise<ChangeMessageResult> {
	const own = await ownMessage(viewerID, messageID);

	if (!own) {
		return { ok: false, reason: 'notFound' };
	}

	await prisma.message.delete({ where: { id: messageID } });
	await emitTo(own.otherID, { event: 'deleted', withUserID: viewerID, messageID });
	await emitTo(viewerID, { event: 'deleted', withUserID: own.otherID, messageID });

	return { ok: true };
}

/** Tells the other person the viewer is typing; nothing is stored. */
export async function sendTyping(viewerID: string, userName: string): Promise<boolean> {
	const person = await findPerson(userName);

	if (!person || person.isSystem || (await isBlockedEitherWay(viewerID, person.userID))) {
		return false;
	}

	const from = await prisma.user.findUnique({
		where: { userID: viewerID },
		select: authorSelect,
	});
	await emitTo(person.userID, { event: 'typing', from: from! });

	return true;
}

/** Messages of the viewer's own conversations that contain every word of the query, newest first. */
export async function searchMessages(viewerID: string, query: string): Promise<MessageSearchHit[]> {
	const words = query.split(/\s+/).filter(Boolean).slice(0, 5);

	if (words.length === 0) {
		return [];
	}

	const rows = await prisma.message.findMany({
		where: {
			// eslint-disable-next-line @typescript-eslint/naming-convention
			AND: words.map((word) => ({
				content: { contains: escapeLike(word), mode: 'insensitive' as const },
			})),
			// eslint-disable-next-line @typescript-eslint/naming-convention
			conversation: { OR: [{ userAID: viewerID }, { userBID: viewerID }] },
		},
		orderBy: { createdAt: 'desc' },
		take: SEARCH_LIMIT,
		include: {
			conversation: {
				include: { userA: { select: authorSelect }, userB: { select: authorSelect } },
			},
		},
	});

	return rows.map((row) => ({
		with:
			row.conversation.userAID === viewerID ? row.conversation.userB : row.conversation.userA,
		message: toMessage(row),
	}));
}

export type ReportResult = 'ok' | 'notFound' | 'duplicate';

/** The recipient reports a message; the report keeps a copy of it and the messages before it. */
export async function reportMessage(
	viewerID: string,
	messageID: string,
	reason?: string,
): Promise<ReportResult> {
	const row = await prisma.message.findFirst({
		where: {
			id: messageID,
			senderID: { not: viewerID },
			kind: 'TEXT',
			// eslint-disable-next-line @typescript-eslint/naming-convention
			conversation: { OR: [{ userAID: viewerID }, { userBID: viewerID }] },
		},
	});

	if (!row) {
		return 'notFound';
	}

	const earlier = await prisma.message.findMany({
		where: { conversationID: row.conversationID, createdAt: { lt: row.createdAt } },
		orderBy: { createdAt: 'desc' },
		take: REPORT_CONTEXT,
		select: { senderID: true, content: true, createdAt: true },
	});

	try {
		await prisma.messageReport.create({
			data: {
				messageID,
				reporterID: viewerID,
				reportedUserID: row.senderID,
				content: row.content,
				context: JSON.stringify(earlier.reverse()),
				reason,
			},
		});
	} catch {
		return 'duplicate';
	}

	return 'ok';
}

/** Open message reports for moderators, newest first. */
export async function listMessageReports(): Promise<MessageReportItem[]> {
	const rows = await prisma.messageReport.findMany({
		orderBy: { createdAt: 'desc' },
		take: 100,
		include: { reporter: { select: authorSelect } },
	});
	const reported = await prisma.user.findMany({
		where: { userID: { in: rows.map((row) => row.reportedUserID) } },
		select: authorSelect,
	});
	const byID = new Map(reported.map((user) => [user.userID, user]));

	return rows.map((row) => ({
		id: row.id,
		createdAt: row.createdAt.toISOString(),
		reporter: row.reporter,
		reported: byID.get(row.reportedUserID) ?? null,
		reason: row.reason ?? undefined,
		content: row.content,
		context: JSON.parse(row.context),
	}));
}

export async function closeMessageReport(id: string): Promise<boolean> {
	return (await prisma.messageReport.deleteMany({ where: { id } })).count > 0;
}
