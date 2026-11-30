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

/** Below this much (decayed) evidence in all active interests together there is no profile worth ranking by. */
export const MIN_STRENGTH = 3;

/**
 * An interest takes part in the search once it holds this much evidence. Above `AUTHOR_DAILY_CAP`
 * on purpose: one author cannot make an interest of their own in a day.
 */
export const ACTIVE_AT = 2.5;
/** Below this an interest is a mere hunch: not searched by, but it may grow into one. */
export const HUNCH_AT = 0.5;
/** A post closer than this (cosine) to an interest's direction belongs to it. The student's cosines are low (same topic, any language: median 0.31, other topic 0.12), so this is far below what e5 would need; chosen by sweep in ml/experiments/profile_experiment.mts. */
export const JOIN_COSINE = 0.2;
/** Two interests closer than this are one; only used when there is no room for a new one. */
export const MERGE_COSINE = 0.8;
export const MAX_INTERESTS = 8;
/** Searches made per page: the strongest active interests, plus one hunch. */
export const MAX_ACTIVE_QUERIES = 3;
/** Fewest results an active interest asks for, whatever its strength next to the others. */
export const MIN_SHARE = 3;
/** Part of the results a hunch asks for. */
export const HUNCH_SHARE = 0.1;

/** One facet of taste: the sum of the vectors of posts about one theme, scaled and faded. */
export interface Interest {
	vector: number[];
	updatedAt: number;
	/** The person's own name for it; wins over the guessed one. */
	name?: string;
	/** Hashtags of the posts that fed it, with counts: a hint for what the vector is about. */
	tags?: Record<string, number>;
}

/** Most hashtags kept per interest. */
export const MAX_TAGS = 12;

/**
 * Taste as a few vectors, one per theme the person keeps coming back to, so "cats" and "cars"
 * stay apart instead of averaging into something in between. It stays on the device; only
 * queries derived from it are ever sent.
 */
export interface InterestProfile {
	modelID: string;
	interests: Interest[];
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
	/** Hashtags of the post, for naming the interest. */
	tags?: string[];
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

const isVector = (value: unknown): value is number[] =>
	Array.isArray(value) && value.length === MODEL_DIMENSIONS && value.every(Number.isFinite);

/**
 * A stored value as a profile, or null when it is not one. A profile saved before interests
 * existed (a single `vector`) becomes one interest.
 */
export function toProfile(value: unknown): InterestProfile | null {
	const profile = value as (Partial<InterestProfile> & { vector?: unknown }) | null;

	if (
		!profile ||
		typeof profile.modelID !== 'string' ||
		typeof profile.updatedAt !== 'number' ||
		(profile.seen !== undefined && !Array.isArray(profile.seen)) ||
		(profile.byAuthor !== undefined && typeof profile.byAuthor !== 'object')
	) {
		return null;
	}

	const interests =
		profile.interests ??
		(isVector(profile.vector)
			? [{ vector: profile.vector, updatedAt: profile.updatedAt }]
			: null);

	if (
		!Array.isArray(interests) ||
		!interests.every((i) => isVector(i?.vector) && typeof i.updatedAt === 'number')
	) {
		return null;
	}

	return { ...profile, interests } as InterestProfile;
}

const fade = (from: number, to: number) => 0.5 ** (Math.max(0, to - from) / HALF_LIFE_MS);
const norm = (vector: number[]) => Math.hypot(...vector);
const dot = (a: number[], b: number[]) => a.reduce((sum, x, i) => sum + x * b[i], 0);
const faded = (interest: Interest, now: number) =>
	interest.vector.map((x) => x * fade(interest.updatedAt, now));
const cosine = (a: number[], b: number[]) => dot(a, b) / (norm(a) * norm(b) || 1);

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
	joinCosine: number = JOIN_COSINE,
): InterestProfile {
	const current = profile?.modelID === modelID ? profile : null;
	const unchanged = (): InterestProfile => current ?? { modelID, interests: [], updatedAt: now };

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

	const entries = Object.entries(byAuthor);

	if (entries.length > MAX_AUTHORS) {
		byAuthor = Object.fromEntries(
			entries.sort((a, b) => b[1].since - a[1].since).slice(0, MAX_AUTHORS),
		);
	}

	return {
		modelID,
		interests: addToInterests(
			current?.interests ?? [],
			postVector,
			weight,
			now,
			joinCosine,
			source?.tags,
		),
		updatedAt: now,
		seen,
		byAuthor,
	};
}

const trimTags = (tags: Record<string, number>) =>
	Object.fromEntries(
		Object.entries(tags)
			.sort((a, b) => b[1] - a[1])
			.slice(0, MAX_TAGS),
	);

function addTags(current: Record<string, number> | undefined, added: string[]) {
	const next = { ...current };

	for (const tag of added) {
		next[tag] = (next[tag] ?? 0) + 1;
	}

	return trimTags(next);
}

/** The profile with interest number `index` renamed; an empty name goes back to the guessed one. */
export function renameInterest(
	profile: InterestProfile,
	index: number,
	name: string,
): InterestProfile {
	const trimmed = name.trim().slice(0, 40);

	return {
		...profile,
		interests: profile.interests.map((interest, n) => {
			if (n !== index) {
				return interest;
			}

			const renamed: Interest = { ...interest, name: trimmed };

			if (!trimmed) {
				delete renamed.name;
			}

			return renamed;
		}),
	};
}

/**
 * The interests after a post of weight `weight`: it joins the interest it is closest to, or, when
 * none is close enough, starts a new one. A negative weight (an unlike) takes back from the
 * closest one. Faded-out interests are dropped; over `MAX_INTERESTS` the two closest merge, or
 * else the weakest goes.
 */
function addToInterests(
	interests: Interest[],
	postVector: number[],
	weight: number,
	now: number,
	joinCosine: number,
	tags: string[] = [],
): Interest[] {
	const live = interests
		.map((i) => ({ ...i, vector: faded(i, now), updatedAt: now }))
		.filter((i) => norm(i.vector) > 1e-9);
	const closest = live
		.map((interest, index) => ({ index, similarity: cosine(interest.vector, postVector) }))
		.sort((a, b) => b.similarity - a.similarity)[0];

	if (closest && closest.similarity >= joinCosine) {
		const joined = live[closest.index];
		live[closest.index] = {
			...joined,
			vector: joined.vector.map((x, i) => x + weight * postVector[i]),
			updatedAt: now,
			...(weight > 0 && { tags: addTags(joined.tags, tags) }),
		};
	} else if (weight > 0) {
		live.push({
			vector: postVector.map((x) => weight * x),
			updatedAt: now,
			...(tags.length > 0 && { tags: addTags(undefined, tags) }),
		});
	}

	const kept = live.filter((i) => norm(i.vector) > 1e-9);

	while (kept.length > MAX_INTERESTS) {
		let pair: [number, number] | null = null;
		let best = MERGE_COSINE;

		for (let a = 0; a < kept.length; a++) {
			for (let b = a + 1; b < kept.length; b++) {
				const similarity = cosine(kept[a].vector, kept[b].vector);

				if (similarity >= best) {
					best = similarity;
					pair = [a, b];
				}
			}
		}

		if (pair) {
			const [a, b] = pair;
			const combined = { ...kept[b].tags };

			for (const [tag, count] of Object.entries(kept[a].tags ?? {})) {
				combined[tag] = (combined[tag] ?? 0) + count;
			}

			kept[a] = {
				...kept[a],
				vector: kept[a].vector.map((x, i) => x + kept[b].vector[i]),
				updatedAt: now,
				...(Object.keys(combined).length > 0 && { tags: trimTags(combined) }),
			};
			kept.splice(b, 1);
		} else {
			const weakest = kept.reduce(
				(w, i, n) => (norm(i.vector) < norm(kept[w].vector) ? n : w),
				0,
			);
			kept.splice(weakest, 1);
		}
	}

	return kept;
}

/** One search to make: a unit vector and how many results to ask for. */
export interface Query {
	vector: number[];
	limit: number;
	/** An active interest is a settled taste; the other kind is a hunch being tried out. */
	active: boolean;
}

/**
 * What to search by, or null while there is too little evidence (cold start). Each of the
 * strongest active interests gets a share of `budget` results in proportion to its strength, but
 * never less than `MIN_SHARE`, so a rare interest is not crowded out by a dominant one. One
 * hunch (a weak, new interest) gets a small share too: how a new taste is found.
 */
export function queryPlan(
	profile: InterestProfile | null,
	now: number,
	budget: number,
): Query[] | null {
	if (!profile) {
		return null;
	}

	const strengths = profile.interests.map((i) => {
		const vector = faded(i, now);
		return { vector, strength: norm(vector) };
	});
	const active = strengths
		.filter((i) => i.strength >= ACTIVE_AT)
		.sort((a, b) => b.strength - a.strength)
		.slice(0, MAX_ACTIVE_QUERIES);
	const total = active.reduce((sum, i) => sum + i.strength, 0);

	if (total < MIN_STRENGTH) {
		return null;
	}

	const hunch = strengths
		.filter((i) => i.strength >= HUNCH_AT && i.strength < ACTIVE_AT)
		.sort((a, b) => b.strength - a.strength)[0];
	const hunchLimit = hunch ? Math.max(1, Math.round(budget * HUNCH_SHARE)) : 0;
	const rest = budget - hunchLimit;
	const floor = Math.min(MIN_SHARE, Math.floor(rest / active.length));
	const shares = active.map((i) => (i.strength / total) * (rest - floor * active.length));
	const limits = shares.map((x) => floor + Math.floor(x));
	// Whole results left over go to the largest fractional parts.
	let left = rest - limits.reduce((a, b) => a + b, 0);
	const byRemainder = shares
		.map((x, n) => ({ n, r: x - Math.floor(x) }))
		.sort((a, b) => b.r - a.r);

	for (const { n } of byRemainder) {
		if (left-- > 0) {
			limits[n]++;
		}
	}

	const unit = (v: number[]) => v.map((x) => x / norm(v));

	return [
		...active.map((i, n) => ({ vector: unit(i.vector), limit: limits[n], active: true })),
		...(hunch ? [{ vector: unit(hunch.vector), limit: hunchLimit, active: false }] : []),
	];
}

/** One interest of the person, seen from a post: how close the post is, and how strong the interest is. */
export interface InterestMatch {
	/** 1 is the person's strongest interest. */
	rank: number;
	cosine: number;
	strength: number;
	state: 'active' | 'hunch' | 'weak';
}

/**
 * How close a post's vector is to each interest of the profile, closest first. Empty for a
 * profile of another model: vectors of different models do not live in the same space.
 */
export function matchInterests(
	profile: InterestProfile | null,
	vector: number[],
	modelID: string,
	now: number,
): InterestMatch[] {
	if (!profile || profile.modelID !== modelID) {
		return [];
	}

	return profile.interests
		.map((interest) => {
			const direction = faded(interest, now);
			const strength = norm(direction);

			return {
				cosine: cosine(vector, direction),
				strength,
				state:
					strength >= ACTIVE_AT
						? ('active' as const)
						: strength >= HUNCH_AT
							? ('hunch' as const)
							: ('weak' as const),
			};
		})
		.sort((a, b) => b.strength - a.strength)
		.map((match, n) => ({ ...match, rank: n + 1 }))
		.sort((a, b) => b.cosine - a.cosine);
}

/** One interest as the person sees it in the list. */
export interface InterestView {
	/** Its place in `profile.interests`, for renaming. */
	index: number;
	/** The faded vector: its length is the strength, its direction what the interest is about. */
	vector: number[];
	strength: number;
	state: 'active' | 'hunch' | 'weak';
	name?: string;
	/** Most used hashtags, most used first. */
	tags: string[];
}

/** The interests of a profile, strongest first, for showing. Empty for a profile of another model. */
export function describeInterests(
	profile: InterestProfile | null,
	modelID: string,
	now: number,
): InterestView[] {
	if (!profile || profile.modelID !== modelID) {
		return [];
	}

	return profile.interests
		.map((interest, index) => {
			const vector = faded(interest, now);
			const strength = norm(vector);

			return {
				index,
				vector,
				strength,
				state:
					strength >= ACTIVE_AT
						? ('active' as const)
						: strength >= HUNCH_AT
							? ('hunch' as const)
							: ('weak' as const),
				name: interest.name,
				tags: Object.entries(interest.tags ?? {})
					.sort((a, b) => b[1] - a[1])
					.slice(0, 3)
					.map(([tag]) => tag),
			};
		})
		.sort((a, b) => b.strength - a.strength);
}
