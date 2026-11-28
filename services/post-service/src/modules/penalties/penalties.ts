import { embeddingText } from '@the-scroll/embedding';
import { prisma } from '../../lib/prisma';
import type { Notifier } from '../../lib/notifier';
import type { VectorClient } from '../../lib/vectors';
import { penaltyOf, type Penalty } from './ladder';

// Other replicas learn of a new violation within this long; tests set 0 to see changes at once.
const CACHE_MS = Number(process.env.PENALTY_CACHE_MS ?? 10_000);
let cache: { at: number; ids: Set<string> } | null = null;

/** Violations that count: the ones nobody cancelled. */
const counted = { cancelledAt: null } as const;

export async function getPenalty(authorID: string): Promise<Penalty> {
	return penaltyOf(await prisma.vectorViolation.findMany({ where: { authorID, ...counted } }));
}

/**
 * Authors with an active penalty. Listings leave their posts out for people who do not follow
 * them; this is a filter by eligibility, not ranking. Memoized for a few seconds per process.
 */
export async function penalizedAuthorIDs(): Promise<Set<string>> {
	if (cache && Date.now() - cache.at < CACHE_MS) {
		return cache.ids;
	}

	const rows = await prisma.vectorViolation.findMany({
		where: counted,
		select: { authorID: true, createdAt: true },
	});
	const byAuthor = new Map<string, { createdAt: Date }[]>();

	for (const row of rows) {
		byAuthor.set(row.authorID, [...(byAuthor.get(row.authorID) ?? []), row]);
	}

	const ids = new Set(
		[...byAuthor].filter(([, list]) => penaltyOf(list).isActive).map(([authorID]) => authorID),
	);
	cache = { at: Date.now(), ids };

	return ids;
}

export interface NewViolation {
	authorID: string;
	postID: string;
	source: 'AUTO' | 'AUDIT';
	cosine?: number;
	moderatorID?: string;
}

/**
 * Records a caught forged vector, unless the author is already under a penalty: a script posting a
 * thousand forged vectors must not climb the ladder to "permanent" in one go, so further ones are
 * only logged. Returns the penalty the author has afterwards and whether a violation was added.
 */
export async function recordViolation(
	violation: NewViolation,
): Promise<{ added: boolean; penalty: Penalty }> {
	const before = await getPenalty(violation.authorID);

	if (before.isActive) {
		console.warn('[penalty] another forged vector while a penalty is active', violation);
		return { added: false, penalty: before };
	}

	await prisma.vectorViolation.create({ data: violation });
	cache = null;

	return { added: true, penalty: await getPenalty(violation.authorID) };
}

/** A moderator withdraws a violation: it stays in the history, marked, and no longer counts. */
export async function cancelViolation(id: string, moderatorID: string): Promise<boolean> {
	const result = await prisma.vectorViolation.updateMany({
		where: { id, cancelledAt: null },
		data: { cancelledAt: new Date(), cancelledByID: moderatorID },
	});
	cache = null;

	return result.count > 0;
}

export async function listViolations(authorID?: string) {
	return prisma.vectorViolation.findMany({
		where: authorID ? { authorID } : {},
		orderBy: { createdAt: 'desc' },
		take: 100,
	});
}

/** The message a person gets from the platform account about their new penalty level. */
export function penaltyNotice(penalty: Penalty): string {
	const base =
		"A post of yours came with a vector that does not match its text, so it was not made by the app's model. ";

	if (penalty.isPermanent) {
		return `${base}This is your third violation: your posts will no longer appear in the feeds, search or trends of people who do not follow you.`;
	}

	const until = penalty.until?.toISOString().slice(0, 10);

	return `${base}Until ${until}, your posts will not appear in the feeds, search or trends of people who do not follow you. Your profile and your followers' feeds are not affected.`;
}

export type AuditOutcome =
	| { result: 'notFound' }
	| { result: 'match' | 'unverifiable'; cosine?: number }
	| { result: 'mismatch'; cosine?: number; isNewViolation: boolean; level: number };

/**
 * Audits one reported post for a moderator: the vector kept for it is compared with a vector
 * recomputed from its text. Only this objective mismatch makes a violation; the moderator's
 * opinion never does. A mismatch also takes the pointer out of the index.
 */
export async function auditPost(
	postID: string,
	moderatorID: string,
	deps: { vectors: VectorClient; notifier: Notifier },
): Promise<AuditOutcome> {
	const post = await prisma.post.findUnique({
		where: { postID },
		select: { authorID: true, content: true, mediaAlts: true, deletedAt: true },
	});

	if (!post || post.deletedAt) {
		return { result: 'notFound' };
	}

	const audit = await deps.vectors.audit(postID, embeddingText(post.content, post.mediaAlts));

	if (audit.result === 'match' || audit.result === 'unverifiable') {
		return { result: audit.result, cosine: audit.cosine };
	}

	await deps.vectors.remove(postID);
	const { added, penalty } = await recordViolation({
		authorID: post.authorID,
		postID,
		source: 'AUDIT',
		cosine: audit.cosine,
		moderatorID,
	});

	if (added) {
		await deps.notifier.notice(post.authorID, penaltyNotice(penalty));
	}

	return { ...audit, result: 'mismatch', isNewViolation: added, level: penalty.level };
}

/** The same follow-up for the automatic check at post time. */
export async function reactToRejectedVector(
	authorID: string,
	postID: string,
	notifier: Notifier,
): Promise<void> {
	const { added, penalty } = await recordViolation({ authorID, postID, source: 'AUTO' });

	if (added) {
		await notifier.notice(authorID, penaltyNotice(penalty));
	}
}
