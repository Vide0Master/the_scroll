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
	/** `signal:postID` of what already counted, so seeing a post again adds nothing. */
	seen?: string[];
	/** What each author's posts have added lately; one author may only add so much. */
	byAuthor?: Record<string, { since: number; weight: number }>;
}

/** Which post a signal is about, for the limits below. */
export interface PostSource {
	postID: string;
	authorID: string;
	/** Their own post: it says something about them, so it is not limited. */
	isOwn: boolean;
}

/** Most `seen` entries kept (the oldest go first). */
export const MAX_SEEN = 500;
export const MAX_AUTHORS = 200;
/**
 * The most one author can add to a profile in a day. With a `MIN_STRENGTH` above it, no single
 * author, however many posts they push into someone's feed, can switch personalisation on or
 * point it where they like.
 */
export const AUTHOR_DAILY_CAP = 2;
export const AUTHOR_WINDOW_MS = 24 * 60 * 60 * 1000;

export const isInterestProfile = (value: unknown): value is InterestProfile => {
	const profile = value as Partial<InterestProfile> | null;

	return (
		!!profile &&
		typeof profile.modelID === 'string' &&
		typeof profile.updatedAt === 'number' &&
		Array.isArray(profile.vector) &&
		profile.vector.length === MODEL_DIMENSIONS &&
		profile.vector.every(Number.isFinite) &&
		(profile.seen === undefined || Array.isArray(profile.seen)) &&
		(profile.byAuthor === undefined || typeof profile.byAuthor === 'object')
	);
};

const fade = (from: number, to: number) => 0.5 ** (Math.max(0, to - from) / HALF_LIFE_MS);
const norm = (vector: number[]) => Math.hypot(...vector);

/**
 * The profile after one more signal. A profile of another model is dropped, never mixed: vectors
 * of different models do not live in the same space. With `source`, a post counts once per kind
 * of signal, an author adds at most `AUTHOR_DAILY_CAP` a day, and an unlike only undoes a like
 * that counted; anything refused leaves the profile as it was.
 */
export function applySignal(
	profile: InterestProfile | null,
	signal: Signal,
	postVector: number[],
	modelID: string,
	now: number,
	source?: PostSource,
): InterestProfile {
	const current = profile?.modelID === modelID ? profile : null;
	const unchanged = (): InterestProfile =>
		current ?? { modelID, vector: postVector.map(() => 0), updatedAt: now };

	let weight = SIGNAL_WEIGHT[signal];
	let seen = current?.seen ?? [];
	let byAuthor = current?.byAuthor ?? {};

	if (source) {
		const key = `${signal}:${source.postID}`;

		if (signal === 'unlike') {
			const liked = `like:${source.postID}`;

			if (!seen.includes(liked)) {
				return unchanged();
			}

			seen = seen.filter((entry) => entry !== liked);
		} else {
			if (seen.includes(key)) {
				return unchanged();
			}

			if (!source.isOwn) {
				const entry = byAuthor[source.authorID];
				const live = entry && now - entry.since < AUTHOR_WINDOW_MS ? entry : null;
				weight = Math.min(weight, AUTHOR_DAILY_CAP - (live?.weight ?? 0));

				if (weight < 1e-9) {
					return unchanged();
				}

				byAuthor = {
					...byAuthor,
					[source.authorID]: {
						since: live?.since ?? now,
						weight: (live?.weight ?? 0) + weight,
					},
				};
			}

			seen = [...seen, key].slice(-MAX_SEEN);
		}
	}

	const factor = current ? fade(current.updatedAt, now) : 0;
	const entries = Object.entries(byAuthor);

	if (entries.length > MAX_AUTHORS) {
		byAuthor = Object.fromEntries(
			entries.sort((a, b) => b[1].since - a[1].since).slice(0, MAX_AUTHORS),
		);
	}

	return {
		modelID,
		vector: postVector.map((x, i) => (current ? current.vector[i] * factor : 0) + weight * x),
		updatedAt: now,
		seen,
		byAuthor,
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
