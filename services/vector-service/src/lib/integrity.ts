import type { VerifyMode } from '../config/env';
import { afterCheck, auditRate, type Reputation, type ReputationStore } from './reputation';

/** Cosine of two vectors that are already unit length. */
export function cosine(a: number[], b: number[]): number {
	return a.reduce((sum, x, i) => sum + x * b[i], 0);
}

export type Verdict =
	/** Recomputed from the text and matched. */
	| 'verified'
	/** Recomputed and did not match. */
	| 'rejected'
	/** A trusted account's post that the random draw did not pick: accepted on trust. */
	| 'unaudited'
	/** No text or no verifier for this model, so nothing to compare with. */
	| 'unverifiable'
	/** The check itself failed (weights missing, crash). */
	| 'error'
	| 'off';

export interface Decision {
	verdict: Verdict;
	/** Whether the vector goes into the search index. */
	index: boolean;
}

export interface IntegrityOptions {
	mode: VerifyMode;
	minCosine: number;
	trustAfter: number;
	trustedAuditRate: number;
	/** The model the server can recompute; vectors of any other model cannot be checked. */
	verifiedModelID: string;
	/** Recomputes the vector of a text. */
	embed: (text: string) => Promise<number[]>;
	reputations: ReputationStore;
	/** A number in [0, 1); injected so tests are deterministic. */
	random?: () => number;
	/**
	 * Whether this exact vector was already submitted. A trusted account's post that the draw
	 * skipped is checked anyway when it repeats one: copying a good vector onto many posts is the
	 * cheap way to use trust, and a repeat costs one check.
	 */
	isRepeat?: (vector: number[]) => Promise<boolean>;
	/** Called once per decision, for counting. */
	count?: (verdict: Verdict) => void;
	log?: (message: string, details: Record<string, unknown>) => void;
}

export interface Submission {
	modelID: string;
	vector: number[];
	/** The post text the vector claims to describe; absent when the caller did not send it. */
	text?: string;
	authorID?: string;
	postID: string;
}

/**
 * Stage F, optimistic verification. The client's vector is checked against the server's own run
 * of the same model on the same text, for every post of an account that has not earned trust yet
 * and for a random few of a trusted one. In `enforce` a vector that fails, or cannot be checked
 * at all, stays out of the index; the post itself is untouched, so a forger loses visibility in
 * recommendations, never the account. The server's vector is used only for the comparison.
 */
export function createIntegrity(options: IntegrityOptions) {
	const random = options.random ?? Math.random;
	const log = options.log ?? (() => undefined);
	const enforcing = options.mode === 'enforce';

	async function check(submission: Submission): Promise<Decision> {
		if (options.mode === 'off') {
			return { verdict: 'off', index: true };
		}

		if (
			submission.modelID !== options.verifiedModelID ||
			!submission.text ||
			!submission.authorID
		) {
			return { verdict: 'unverifiable', index: !enforcing };
		}

		const reputation: Reputation = await options.reputations.get(submission.authorID);

		const repeat = await options.isRepeat?.(submission.vector).catch(() => false);

		if (!repeat && random() >= auditRate(reputation, options)) {
			return { verdict: 'unaudited', index: true };
		}

		let similarity: number;

		try {
			similarity = cosine(submission.vector, await options.embed(submission.text));
		} catch (error) {
			log('integrity check could not run', {
				postID: submission.postID,
				error: String(error),
			});
			return { verdict: 'error', index: !enforcing };
		}

		const passed = similarity >= options.minCosine;
		await options.reputations
			.set(submission.authorID, afterCheck(reputation, passed))
			.catch(() => undefined);

		if (!passed) {
			log('vector does not match its text', {
				postID: submission.postID,
				authorID: submission.authorID,
				cosine: similarity,
				mode: options.mode,
			});
		}

		return passed
			? { verdict: 'verified', index: true }
			: { verdict: 'rejected', index: !enforcing };
	}

	return async function decide(submission: Submission): Promise<Decision> {
		const decision = await check(submission);
		options.count?.(decision.verdict);
		return decision;
	};
}
