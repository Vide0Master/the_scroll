/** What the server remembers about an account's vectors: only counts, never anything the person wrote. */
export interface Reputation {
	/** Checks passed in a row since the last failed one (or since the account began). */
	passedInARow: number;
	failed: number;
}

export const NEW_ACCOUNT: Reputation = { passedInARow: 0, failed: 0 };

/**
 * Share of this account's posts the server re-checks. Everyone starts fully checked and earns a
 * low rate by passing `trustAfter` checks in a row; one failure starts the count over, so a forger
 * who built trust loses it at the first caught post.
 */
export function auditRate(
	reputation: Reputation,
	options: { trustAfter: number; trustedAuditRate: number },
): number {
	return reputation.passedInARow >= options.trustAfter ? options.trustedAuditRate : 1;
}

export function afterCheck(reputation: Reputation, passed: boolean): Reputation {
	return passed
		? { ...reputation, passedInARow: reputation.passedInARow + 1 }
		: { passedInARow: 0, failed: reputation.failed + 1 };
}

/** Where reputations live. A store that cannot answer means "unknown", which is the strictest case. */
export interface ReputationStore {
	get(authorID: string): Promise<Reputation>;
	set(authorID: string, reputation: Reputation): Promise<void>;
}
