import { prisma } from './prisma';
import { hub, messageChannel } from './realtime';

/** The platform's own account. `thescroll` is reserved in `isReservedUserName`, so nobody else can hold it. */
const SYSTEM_USER_NAME = 'thescroll';

let systemID: string | null = null;

const authorSelect = {
	userID: true,
	userName: true,
	visibleName: true,
	avatarUrl: true,
	isSystem: true,
} as const;

/**
 * Creates the platform account when it is missing (idempotent, run at startup by every replica).
 * It has no usable password (`!` is not a bcrypt hash, so no password matches) and
 * `authenticateUser` refuses it anyway; the avatar and banner stay the standard placeholders.
 */
export async function ensureSystemAccount(): Promise<string> {
	if (systemID) {
		return systemID;
	}

	const row = await prisma.user.upsert({
		where: { userName: SYSTEM_USER_NAME },
		create: {
			userName: SYSTEM_USER_NAME,
			visibleName: 'The Scroll',
			email: 'system@thescroll.invalid',
			password: '!',
			isSystem: true,
		},
		update: { isSystem: true },
		select: { userID: true },
	});

	systemID = row.userID;
	return systemID;
}

/** Delivers a notice to one person's conversation list as a message from the platform account. */
export async function sendSystemMessage(recipientID: string, text: string): Promise<void> {
	const senderID = await ensureSystemAccount();

	if (senderID === recipientID) {
		return;
	}

	const [a, b] = senderID < recipientID ? [senderID, recipientID] : [recipientID, senderID];
	const conversation = await prisma.conversation.upsert({
		// eslint-disable-next-line @typescript-eslint/naming-convention
		where: { userAID_userBID: { userAID: a, userBID: b } },
		create: { userAID: a, userBID: b },
		update: {},
		select: { id: true },
	});
	const row = await prisma.message.create({
		data: { conversationID: conversation.id, senderID, content: text, kind: 'SYSTEM' },
	});
	await prisma.conversation.update({
		where: { id: conversation.id },
		data: { lastMessageAt: row.createdAt },
	});

	const from = await prisma.user.findUnique({
		where: { userID: senderID },
		select: authorSelect,
	});
	await hub.publish(messageChannel(recipientID), {
		from,
		message: {
			id: row.id,
			senderID,
			content: row.content,
			createdAt: row.createdAt.toISOString(),
			isDelivered: false,
			isRead: false,
			isSystem: true,
		},
	});
}

/** A notice that must not break the action it reports: failures are logged, never thrown. */
export function noticeFor(recipientID: string, text: string): void {
	sendSystemMessage(recipientID, text).catch((error) =>
		console.error('System notice was not sent:', error),
	);
}
