const DAY_MS = 86_400_000;

/** How long each violation of the ladder lasts, in days; the one after the last is permanent. */
export const PENALTY_DAYS = [7, 30] as const;

export interface Penalty {
	/** Violations counted (cancelled ones are not), expired ones included. */
	level: number;
	isActive: boolean;
	/** When it ends; null while it is permanent or when there is nothing to end. */
	until: Date | null;
	isPermanent: boolean;
}

/**
 * The penalty an account has now, derived from its violations: the nth violation (expired and
 * older ones count, cancelled ones do not) sets the length, counted from the newest one. The third
 * and later are permanent. Nothing is stored, so cancelling a violation lowers it at once.
 */
export function penaltyOf(violations: { createdAt: Date }[], now: Date = new Date()): Penalty {
	const level = violations.length;

	if (level === 0) {
		return { level, isActive: false, until: null, isPermanent: false };
	}

	if (level > PENALTY_DAYS.length) {
		return { level, isActive: true, until: null, isPermanent: true };
	}

	const newest = Math.max(...violations.map((violation) => violation.createdAt.getTime()));
	const until = new Date(newest + PENALTY_DAYS[level - 1] * DAY_MS);

	return { level, isActive: until > now, until, isPermanent: false };
}
