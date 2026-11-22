import type { AuthorProfile, ConversationSummary, DirectMessage } from '@the-scroll/types';
import { hub, messageChannel } from '../../lib/realtime';
import { prisma } from '../../lib/prisma';
import { isBlockedEitherWay } from '../blocks/blocks.service';

const THREAD_PAGE = 50;
const INBOX_LIMIT = 100;
const authorSelect = { userID: true, userName: true, visibleName: true, avatarUrl: true } as const;

interface MessageRow {
	id: string;
	senderID: string;
	content: string;
	createdAt: Date;
	readAt: Date | null;
}

const toMessage = (row: MessageRow): DirectMessage => ({
	id: row.id,
	senderID: row.senderID,
	content: row.content,
	createdAt: row.createdAt.toISOString(),
	isRead: row.readAt !== null,
});

/** The smaller id is always `userAID`, so either side finds the same conversation. */
const pairOf = (x: string, y: string) => (x < y ? { a: x, b: y } : { a: y, b: x });

async function findPerson(userName: string) {
	return prisma.user.findFirst({
		where: { userName: { equals: userName, mode: 'insensitive' }, bannedAt: null },
		select: authorSelect,
	});
}

export type SendResult = { message: DirectMessage } | { error: 'notFound' | 'self' | 'blocked' };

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
	await hub.publish(messageChannel(person.userID), { from: sender, message });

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
		data: { readAt: new Date() },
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

	return rows.flatMap((row) =>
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
}
