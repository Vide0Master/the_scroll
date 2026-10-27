import { MODEL_DIMENSIONS } from '../embedding/protocol';

/** What a person did with a post; how much each says about their taste. */
export type Signal = 'like' | 'unlike' | 'reply' | 'post' | 'view';

export const SIGNAL_WEIGHT: Record<Signal, number> = {
	like: 1,
	// Undoing a like takes back exactly what it added.
	unlike: -1,
	reply: 1.5,
	post: 1.5,
	// Weak on purpose: it only says the post was on screen, and the feed chose what is shown.
	view: 0.1,
};

/** An interest older than this counts half as much. */
export const HALF_LIFE_MS = 14 * 24 * 60 * 60 * 1000;

/** Below this much (decayed) evidence there is no profile worth ranking by. */
export const MIN_STRENGTH = 3;

/**
 * Taste as one vector: the sum of the vectors of posts the person dealt with, each scaled by its
 * signal and faded with age. It stays on the device; only a query derived from it is ever sent.
 */
export interface InterestProfile {
	modelID: string;
	vector: number[];
	updatedAt: number;
}

export const isInterestProfile = (value: unknown): value is InterestProfile => {
	const profile = value as Partial<InterestProfile> | null;

	return (
		!!profile &&
		typeof profile.modelID === 'string' &&
		typeof profile.updatedAt === 'number' &&
		Array.isArray(profile.vector) &&
		profile.vector.length === MODEL_DIMENSIONS &&
		profile.vector.every(Number.isFinite)
	);
};

const fade = (from: number, to: number) => 0.5 ** (Math.max(0, to - from) / HALF_LIFE_MS);
const norm = (vector: number[]) => Math.hypot(...vector);

/**
 * The profile after one more signal. A profile of another model is dropped, never mixed: vectors
 * of different models do not live in the same space.
 */
export function applySignal(
	profile: InterestProfile | null,
	signal: Signal,
	postVector: number[],
	modelID: string,
	now: number,
): InterestProfile {
	const current = profile?.modelID === modelID ? profile : null;
	const factor = current ? fade(current.updatedAt, now) : 0;
	const weight = SIGNAL_WEIGHT[signal];

	return {
		modelID,
		vector: postVector.map((x, i) => (current ? current.vector[i] * factor : 0) + weight * x),
		updatedAt: now,
	};
}

/** The unit vector to search by, or null while there is too little evidence (cold start). */
export function queryVector(profile: InterestProfile | null, now: number): number[] | null {
	if (!profile) {
		return null;
	}

	const faded = profile.vector.map((x) => x * fade(profile.updatedAt, now));
	const strength = norm(faded);

	return strength < MIN_STRENGTH ? null : faded.map((x) => x / strength);
}
