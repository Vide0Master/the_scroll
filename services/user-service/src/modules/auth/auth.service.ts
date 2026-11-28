import { createHash, randomBytes } from 'node:crypto';
import { prisma } from '../../lib/prisma';
import { hash, compareToHash } from '../../lib/bcrypt';
import type { MediaUsageClient } from '@the-scroll/backend-core';
import { noticeFor } from '../../lib/systemAccount';
import { queueMail } from '../../lib/mailQueue';
import { removeAuthorPosts } from '../../lib/posts';
import { config } from '../../config/env';
import { isReservedUserName, NAME_CHANGE_INTERVAL_DAYS } from '@the-scroll/types';
import { MailStatus } from '../../../prisma/generated/prisma/client';

const TOKEN_TTL_MS = 24 * 60 * 60 * 1000;
const CONFIRMED_RETENTION_MS = 60 * 60 * 1000;
const RESEND_COOLDOWN_MS = 60 * 1000;
const MAX_SENDS = 5;
const RESET_TTL_MS = 60 * 60 * 1000;
const RESET_COOLDOWN_MS = 60 * 1000;

function hashToken(token: string) {
	return createHash('sha256').update(token).digest('hex');
}

function generateToken() {
	return randomBytes(32).toString('base64url');
}

function secondsUntilResend(lastSentAt: Date | null) {
	if (!lastSentAt) {
		return 0;
	}

	const remaining = lastSentAt.getTime() + RESEND_COOLDOWN_MS - Date.now();
	return remaining > 0 ? Math.ceil(remaining / 1000) : 0;
}

async function purgeExpiredRegistrations() {
	await prisma.pendingRegistration.deleteMany({
		where: { expiresAt: { lt: new Date() } },
	});
}

export async function checkAvailability(email?: string, username?: string) {
	const result: {
		emailAvailable?: boolean;
		emailBlocked?: boolean;
		usernameAvailable?: boolean;
	} = {};

	// A registration whose mail never left holds nothing: the person must be able to try again.
	const activePending = {
		expiresAt: { gt: new Date() },
		mailStatus: { notIn: [MailStatus.CONFIRMED, MailStatus.FAILED] },
	};

	if (email) {
		const [user, pending, blocked] = await Promise.all([
			prisma.user.findFirst({ where: { email } }),
			prisma.pendingRegistration.findFirst({ where: { email, ...activePending } }),
			prisma.blockedEmail.findUnique({ where: { email: normalizeEmail(email) } }),
		]);
		result.emailAvailable = user === null && pending === null && blocked === null;
		result.emailBlocked = blocked !== null;
	}

	if (username) {
		const [user, pending] = await Promise.all([
			prisma.user.findFirst({ where: { userName: username } }),
			prisma.pendingRegistration.findFirst({
				where: { userName: username, ...activePending },
			}),
		]);
		result.usernameAvailable =
			user === null && pending === null && !isReservedUserName(username);
	}

	return result;
}

/** Blocked emails are stored lowercased; this is the form to compare in. */
export function normalizeEmail(email: string): string {
	return email.trim().toLowerCase();
}

export type PendingRegistrationResult =
	| { conflict: 'email' | 'username' | 'blocked' }
	| { conflict?: undefined; id: string; token: string };

// Same email may re-register while pending, and `replacesID` lets the user drop their own
// earlier pending row after editing the data (e.g. a mistyped email).
export async function createPendingRegistration(
	email: string,
	userName: string,
	passwordPlain: string,
	replacesID?: string,
): Promise<PendingRegistrationResult> {
	await purgeExpiredRegistrations();

	const passwordHash = await hash(passwordPlain);
	const token = generateToken();

	return prisma.$transaction(async (tx) => {
		await tx.pendingRegistration.deleteMany({
			where: {
				// eslint-disable-next-line @typescript-eslint/naming-convention
				OR: [
					{ email },
					{ userName, mailStatus: MailStatus.FAILED },
					...(replacesID ? [{ id: replacesID }] : []),
				],
				mailStatus: { not: MailStatus.CONFIRMED },
			},
		});

		if (await tx.blockedEmail.findUnique({ where: { email: normalizeEmail(email) } })) {
			return { conflict: 'blocked' as const };
		}

		if (await tx.user.findFirst({ where: { email } })) {
			return { conflict: 'email' as const };
		}

		const [userByName, pendingByName] = await Promise.all([
			tx.user.findFirst({ where: { userName } }),
			tx.pendingRegistration.findFirst({ where: { userName } }),
		]);
		if (userByName || pendingByName || isReservedUserName(userName)) {
			return { conflict: 'username' as const };
		}

		const pending = await tx.pendingRegistration.create({
			data: {
				email,
				userName,
				passwordHash,
				tokenHash: hashToken(token),
				expiresAt: new Date(Date.now() + TOKEN_TTL_MS),
			},
		});

		return { id: pending.id, token };
	});
}

// Queues the link for the mail worker; it reports SENT or FAILED later (`applyMailResult`).
export async function dispatchVerification(id: string, email: string, token: string) {
	const url = `${config.appPublicUrl}/auth/verify?token=${encodeURIComponent(token)}`;
	const result = await queueMail('verification', email, url, id);

	await prisma.pendingRegistration.update({
		where: { id },
		data: {
			mailStatus: result.queued ? MailStatus.PENDING : MailStatus.FAILED,
			mailError: result.queued ? null : result.error,
			lastSentAt: new Date(),
			sendCount: { increment: 1 },
		},
	});

	return {
		ok: result.queued,
		status: result.queued ? MailStatus.PENDING : MailStatus.FAILED,
		error: result.queued ? undefined : result.error,
	};
}

export type ResendResult =
	| { ok: true; status: MailStatus }
	| { ok: false; reason: 'notFound' | 'limit' }
	| { ok: false; reason: 'cooldown'; retryAfter: number };

export async function resendVerification(id: string): Promise<ResendResult> {
	const pending = await prisma.pendingRegistration.findUnique({ where: { id } });

	if (!pending || pending.expiresAt < new Date() || pending.mailStatus === MailStatus.CONFIRMED) {
		return { ok: false, reason: 'notFound' };
	}

	if (pending.sendCount >= MAX_SENDS) {
		return { ok: false, reason: 'limit' };
	}

	const retryAfter = secondsUntilResend(pending.lastSentAt);
	if (retryAfter > 0) {
		return { ok: false, reason: 'cooldown', retryAfter };
	}

	// A fresh token invalidates the link from the previous email.
	const token = generateToken();
	await prisma.pendingRegistration.update({
		where: { id },
		data: { tokenHash: hashToken(token), expiresAt: new Date(Date.now() + TOKEN_TTL_MS) },
	});

	const result = await dispatchVerification(id, pending.email, token);
	return { ok: true, status: result.status };
}

export async function getRegistrationStatus(id: string) {
	const pending = await prisma.pendingRegistration.findUnique({ where: { id } });

	if (!pending || pending.expiresAt < new Date()) {
		return null;
	}

	return {
		status: pending.mailStatus,
		retryAfter: secondsUntilResend(pending.lastSentAt),
		error: pending.mailError ?? undefined,
	};
}

// Returns null for an unknown, used or expired token.
export async function confirmRegistration(token: string) {
	return prisma.$transaction(async (tx) => {
		const pending = await tx.pendingRegistration.findUnique({
			where: { tokenHash: hashToken(token) },
		});

		if (
			!pending ||
			pending.expiresAt < new Date() ||
			pending.mailStatus === MailStatus.CONFIRMED
		) {
			return null;
		}

		// Blocked after the form was sent: the link must not create the account.
		if (await tx.blockedEmail.findUnique({ where: { email: normalizeEmail(pending.email) } })) {
			await tx.pendingRegistration.delete({ where: { id: pending.id } });
			return null;
		}

		const user = await tx.user.create({
			data: {
				email: pending.email,
				userName: pending.userName,
				password: pending.passwordHash,
			},
		});

		// Keep the row briefly so the waiting registration tab can see CONFIRMED,
		// but drop the password hash and kill the token.
		await tx.pendingRegistration.update({
			where: { id: pending.id },
			data: {
				mailStatus: MailStatus.CONFIRMED,
				passwordHash: '',
				tokenHash: generateToken(),
				expiresAt: new Date(Date.now() + CONFIRMED_RETENTION_MS),
			},
		});

		return user;
	});
}

export async function authenticateUser(loginName: string, passwordPlain: string) {
	const user = await prisma.user.findFirst({
		where: {
			// eslint-disable-next-line @typescript-eslint/naming-convention
			OR: [{ userName: loginName }, { email: loginName }],
		},
	});

	// The platform account has no password anyone could know, but never lets a session start.
	if (!user || user.isSystem) {
		return null;
	}

	const isPasswordValid = await compareToHash(passwordPlain, user.password);
	if (!isPasswordValid) {
		return null;
	}

	return user;
}

/** Ends one session; a token that matches nothing is not an error (logging out twice is fine). */
export async function deleteSession(sessionID: string) {
	await prisma.session.deleteMany({ where: { sessionID } });
}

export async function createSession(userID: string) {
	return prisma.session.create({
		data: { userID },
	});
}

/**
 * Mails a reset link when an active account has this email, and says nothing either way, so the
 * answer cannot be used to find out who is registered. A new link replaces the earlier one, and
 * one is sent at most once a minute per account.
 */
export async function requestPasswordReset(email: string): Promise<void> {
	const user = await prisma.user.findFirst({
		where: { email: { equals: email, mode: 'insensitive' } },
	});

	if (!user || user.bannedAt) {
		return;
	}

	const last = await prisma.passwordReset.findFirst({
		where: { userID: user.userID },
		orderBy: { createdAt: 'desc' },
	});

	if (last && last.createdAt.getTime() + RESET_COOLDOWN_MS > Date.now()) {
		return;
	}

	const token = generateToken();

	await prisma.$transaction([
		prisma.passwordReset.deleteMany({ where: { userID: user.userID } }),
		prisma.passwordReset.create({
			data: {
				userID: user.userID,
				tokenHash: hashToken(token),
				expiresAt: new Date(Date.now() + RESET_TTL_MS),
			},
		}),
	]);

	const url = `${config.appPublicUrl}/auth/reset?token=${encodeURIComponent(token)}`;
	const result = await queueMail('passwordReset', user.email, url);

	if (!result.queued) {
		console.error('Password reset email was not queued:', result.error);
	}
}

/**
 * Sets the new password behind a valid, unused link and ends every session of the account, so
 * whoever had the old password is signed out. False for an unknown, used or expired link.
 */
export async function resetPassword(token: string, passwordPlain: string): Promise<boolean> {
	const reset = await prisma.passwordReset.findUnique({ where: { tokenHash: hashToken(token) } });

	if (!reset || reset.expiresAt < new Date()) {
		return false;
	}

	const passwordHash = await hash(passwordPlain);

	await prisma.$transaction([
		prisma.user.update({ where: { userID: reset.userID }, data: { password: passwordHash } }),
		prisma.passwordReset.deleteMany({ where: { userID: reset.userID } }),
		prisma.session.deleteMany({ where: { userID: reset.userID } }),
	]);
	noticeFor(
		reset.userID,
		'Your password was changed with a reset link, and you were signed out everywhere. If this was not you, reset it again and check your email account.',
	);

	return true;
}

/** Change of password by a signed-in person who knows the current one; other sessions end. */
export async function changePassword(
	userID: string,
	currentPlain: string,
	newPlain: string,
	keepSessionID: string,
): Promise<'ok' | 'wrongPassword'> {
	const user = await prisma.user.findUnique({ where: { userID } });

	if (!user || !(await compareToHash(currentPlain, user.password))) {
		return 'wrongPassword';
	}

	const passwordHash = await hash(newPlain);

	await prisma.$transaction([
		prisma.user.update({ where: { userID }, data: { password: passwordHash } }),
		prisma.session.deleteMany({ where: { userID, sessionID: { not: keepSessionID } } }),
	]);
	noticeFor(
		userID,
		'Your password was changed, and your other sessions were ended. If this was not you, reset it now.',
	);

	return 'ok';
}

/**
 * Deletes the account for good after the password was confirmed. post-service goes first (its
 * posts become "deleted" placeholders, files and vectors are released); if it fails nothing here
 * has changed and the call can simply be repeated. Follows, notifications, settings and reset
 * links go with the row, the sessions are removed in the same step, and the name and email are
 * free again. The avatar and banner are released inside the transaction like a profile edit does.
 */
export async function deleteAccount(
	userID: string,
	passwordPlain: string,
	media: MediaUsageClient,
): Promise<'ok' | 'wrongPassword'> {
	const user = await prisma.user.findUnique({ where: { userID } });

	if (!user || !(await compareToHash(passwordPlain, user.password))) {
		return 'wrongPassword';
	}

	await removeAuthorPosts(userID);

	await prisma.$transaction(async (tx) => {
		await tx.session.deleteMany({ where: { userID } });
		await tx.user.delete({ where: { userID } });
		await media.sync({
			ownerID: userID,
			usages: [
				{ kind: 'avatar', refID: userID, urls: [] },
				{ kind: 'banner', refID: userID, urls: [] },
			],
		});
	});

	return 'ok';
}

const EMAIL_CHANGE_TTL_MS = 60 * 60 * 1000;
const CHANGE_INTERVAL_MS = NAME_CHANGE_INTERVAL_DAYS * 24 * 60 * 60 * 1000;

/** Seconds until `changedAt` + the monthly interval, or 0 when a change is allowed now. */
function secondsUntilChange(changedAt: Date | null) {
	if (!changedAt) {
		return 0;
	}

	const remaining = changedAt.getTime() + CHANGE_INTERVAL_MS - Date.now();
	return remaining > 0 ? Math.ceil(remaining / 1000) : 0;
}

export type ChangeResult =
	| { result: 'ok' }
	| { result: 'wrongPassword' | 'taken' | 'same' | 'blocked' }
	| { result: 'tooSoon'; retryAfter: number };

/**
 * Renames the account, at most once a month. The old name is free for anyone afterwards, so posts
 * keep pointing at the account by id (post-service resolves mentions through `/users/by-ids`).
 */
export async function changeUserName(
	userID: string,
	userName: string,
	passwordPlain: string,
): Promise<ChangeResult> {
	const user = await prisma.user.findUnique({ where: { userID } });

	if (!user || !(await compareToHash(passwordPlain, user.password))) {
		return { result: 'wrongPassword' };
	}

	if (user.userName === userName) {
		return { result: 'same' };
	}

	// Answered like a taken name: the reserved list is not something to probe.
	if (isReservedUserName(userName)) {
		return { result: 'taken' };
	}

	const retryAfter = secondsUntilChange(user.userNameChangedAt);

	if (retryAfter > 0) {
		return { result: 'tooSoon', retryAfter };
	}

	return prisma.$transaction(async (tx) => {
		const [userByName, pendingByName] = await Promise.all([
			tx.user.findFirst({ where: { userName } }),
			tx.pendingRegistration.findFirst({
				where: {
					userName,
					expiresAt: { gt: new Date() },
					mailStatus: { not: MailStatus.CONFIRMED },
				},
			}),
		]);

		if (userByName || pendingByName) {
			return { result: 'taken' as const };
		}

		await tx.user.update({
			where: { userID },
			data: { userName, userNameChangedAt: new Date() },
		});
		noticeFor(
			userID,
			`Your username was changed to @${userName}. You can change it again in 30 days.`,
		);
		return { result: 'ok' as const };
	});
}

/**
 * Mails a confirmation link to the NEW address; the account keeps the old one until it is opened.
 * The monthly limit is checked here and again when the link is used.
 */
export async function requestEmailChange(
	userID: string,
	newEmail: string,
	passwordPlain: string,
): Promise<ChangeResult> {
	const user = await prisma.user.findUnique({ where: { userID } });

	if (!user || !(await compareToHash(passwordPlain, user.password))) {
		return { result: 'wrongPassword' };
	}

	if (normalizeEmail(user.email) === normalizeEmail(newEmail)) {
		return { result: 'same' };
	}

	const retryAfter = secondsUntilChange(user.emailChangedAt);

	if (retryAfter > 0) {
		return { result: 'tooSoon', retryAfter };
	}

	const availability = await checkAvailability(newEmail);

	if (availability.emailBlocked) {
		return { result: 'blocked' };
	}

	if (!availability.emailAvailable) {
		return { result: 'taken' };
	}

	const token = generateToken();

	await prisma.$transaction([
		prisma.emailChange.deleteMany({ where: { userID } }),
		prisma.emailChange.create({
			data: {
				userID,
				newEmail,
				tokenHash: hashToken(token),
				expiresAt: new Date(Date.now() + EMAIL_CHANGE_TTL_MS),
			},
		}),
	]);

	const url = `${config.appPublicUrl}/auth/email?token=${encodeURIComponent(token)}`;
	const mail = await queueMail('emailChange', newEmail, url, userID);

	if (!mail.queued) {
		await prisma.emailChange.deleteMany({ where: { userID } });
		throw new Error(mail.error);
	}

	noticeFor(
		userID,
		`A change of your email to ${newEmail} was requested. Nothing changes until the link sent to that address is opened. If this was not you, change your password.`,
	);

	return { result: 'ok' };
}

/** Applies a pending change behind a valid link. False for an unknown, used or expired link, or when the address was taken meanwhile. */
export async function confirmEmailChange(token: string): Promise<boolean> {
	return prisma.$transaction(async (tx) => {
		const change = await tx.emailChange.findUnique({ where: { tokenHash: hashToken(token) } });

		if (!change || change.expiresAt < new Date()) {
			return false;
		}

		const user = await tx.user.findUnique({ where: { userID: change.userID } });

		const stillFree =
			user &&
			!user.bannedAt &&
			secondsUntilChange(user.emailChangedAt) === 0 &&
			!(await tx.user.findFirst({ where: { email: change.newEmail } })) &&
			!(await tx.blockedEmail.findUnique({
				where: { email: normalizeEmail(change.newEmail) },
			}));

		await tx.emailChange.delete({ where: { id: change.id } });

		if (!stillFree) {
			return false;
		}

		await tx.user.update({
			where: { userID: change.userID },
			data: { email: change.newEmail, emailChangedAt: new Date() },
		});
		noticeFor(change.userID, `Your email was changed to ${change.newEmail}.`);

		return true;
	});
}

/**
 * Applies the mail worker's report. A registration mail records SENT or FAILED; a failed
 * email-change mail drops the pending change (as a synchronous failure used to), so the person
 * can ask again without waiting for the link to expire.
 */
export async function applyMailResult(
	kind: 'verification' | 'emailChange',
	refID: string,
	ok: boolean,
	error?: string,
) {
	if (kind === 'verification') {
		await prisma.pendingRegistration.updateMany({
			// CONFIRMED stays: the link may already have been opened.
			where: { id: refID, mailStatus: MailStatus.PENDING },
			data: {
				mailStatus: ok ? MailStatus.SENT : MailStatus.FAILED,
				mailError: ok ? null : (error ?? 'Unknown error'),
			},
		});
	} else if (!ok) {
		await prisma.emailChange.deleteMany({ where: { userID: refID } });
	}
}
