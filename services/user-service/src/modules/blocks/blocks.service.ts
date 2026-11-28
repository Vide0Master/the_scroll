import type { AuthorProfile } from '@the-scroll/types';
import { prisma } from '../../lib/prisma';

export type RelationResult = 'ok' | 'notFound' | 'self';

const profileSelect = {
	userID: true,
	userName: true,
	visibleName: true,
	avatarUrl: true,
} as const;

async function findTarget(userName: string) {
	const target = await prisma.user.findUnique({
		where: { userName },
		select: { userID: true, isSystem: true },
	});

	// Nobody blocks or mutes the platform account: it carries notices that must arrive.
	return target?.isSystem ? null : target;
}

/**
 * Blocks `userName`. Following in both directions is dropped in the same step, so a blocked pair
 * is never left connected. Idempotent.
 */
export async function blockUser(blockerID: string, userName: string): Promise<RelationResult> {
	const target = await findTarget(userName);

	if (!target) {
		return 'notFound';
	}

	if (target.userID === blockerID) {
		return 'self';
	}

	await prisma.$transaction([
		prisma.block.upsert({
			// eslint-disable-next-line @typescript-eslint/naming-convention
			where: { blockerID_blockedID: { blockerID, blockedID: target.userID } },
			create: { blockerID, blockedID: target.userID },
			update: {},
		}),
		prisma.follow.deleteMany({
			where: {
				// eslint-disable-next-line @typescript-eslint/naming-convention
				OR: [
					{ followerID: blockerID, followeeID: target.userID },
					{ followerID: target.userID, followeeID: blockerID },
				],
			},
		}),
	]);

	return 'ok';
}

export async function unblockUser(blockerID: string, userName: string): Promise<RelationResult> {
	const target = await findTarget(userName);

	if (!target) {
		return 'notFound';
	}

	await prisma.block.deleteMany({ where: { blockerID, blockedID: target.userID } });
	return 'ok';
}

export async function muteUser(muterID: string, userName: string): Promise<RelationResult> {
	const target = await findTarget(userName);

	if (!target) {
		return 'notFound';
	}

	if (target.userID === muterID) {
		return 'self';
	}

	await prisma.mute.upsert({
		// eslint-disable-next-line @typescript-eslint/naming-convention
		where: { muterID_mutedID: { muterID, mutedID: target.userID } },
		create: { muterID, mutedID: target.userID },
		update: {},
	});

	return 'ok';
}

export async function unmuteUser(muterID: string, userName: string): Promise<RelationResult> {
	const target = await findTarget(userName);

	if (!target) {
		return 'notFound';
	}

	await prisma.mute.deleteMany({ where: { muterID, mutedID: target.userID } });
	return 'ok';
}

/** Whether one of the two has blocked the other. */
export async function isBlockedEitherWay(a: string, b: string): Promise<boolean> {
	const count = await prisma.block.count({
		where: {
			// eslint-disable-next-line @typescript-eslint/naming-convention
			OR: [
				{ blockerID: a, blockedID: b },
				{ blockerID: b, blockedID: a },
			],
		},
	});

	return count > 0;
}

/** Whether `muterID` has muted `mutedID`. */
export async function hasMuted(muterID: string, mutedID: string): Promise<boolean> {
	return (await prisma.mute.count({ where: { muterID, mutedID } })) > 0;
}

/**
 * Accounts whose posts the viewer should not see in lists: the ones they blocked or muted and the
 * ones that blocked them. Muting someone does not hide the muter from them, blocking does.
 */
export async function getHiddenIDs(viewerID: string): Promise<string[]> {
	const [blocked, blockedBy, muted] = await Promise.all([
		prisma.block.findMany({ where: { blockerID: viewerID }, select: { blockedID: true } }),
		prisma.block.findMany({ where: { blockedID: viewerID }, select: { blockerID: true } }),
		prisma.mute.findMany({ where: { muterID: viewerID }, select: { mutedID: true } }),
	]);

	return [
		...new Set([
			...blocked.map((row) => row.blockedID),
			...blockedBy.map((row) => row.blockerID),
			...muted.map((row) => row.mutedID),
		]),
	];
}

/** The two lists a person manages in Settings. */
export async function getRelationLists(viewerID: string): Promise<{
	blocked: AuthorProfile[];
	muted: AuthorProfile[];
}> {
	const [blocked, muted] = await Promise.all([
		prisma.block.findMany({
			where: { blockerID: viewerID },
			orderBy: { createdAt: 'desc' },
			select: { blocked: { select: profileSelect } },
		}),
		prisma.mute.findMany({
			where: { muterID: viewerID },
			orderBy: { createdAt: 'desc' },
			select: { muted: { select: profileSelect } },
		}),
	]);

	return {
		blocked: blocked.map((row) => row.blocked),
		muted: muted.map((row) => row.muted),
	};
}
