import { expect, test } from '@playwright/test';
import { setEmbedder } from '../../../services/frontend-service/src/scripts/embedding/client';
import {
	MODEL_DIMENSIONS,
	MODEL_ID,
} from '../../../services/frontend-service/src/scripts/embedding/protocol';
import {
	AUTHOR_DAILY_CAP,
	AUTHOR_WINDOW_MS,
	HALF_LIFE_MS,
	MAX_SEEN,
	MIN_STRENGTH,
	applySignal,
	describeInterests,
	matchInterests,
	renameInterest,
	queryPlan,
	toProfile,
	ACTIVE_AT,
	MAX_INTERESTS,
	type InterestProfile,
	type PostSource,
} from '../../../services/frontend-service/src/scripts/interest/profile';
import {
	NAME_COSINE,
	guessTopics,
} from '../../../services/frontend-service/src/scripts/interest/naming';
import {
	CHRONOLOGICAL_SHARE,
	mixPage,
} from '../../../services/frontend-service/src/scripts/interest/rank';
import {
	clearProfile,
	loadProfile,
} from '../../../services/frontend-service/src/scripts/interest/store';
import { trackInteraction } from '../../../services/frontend-service/src/scripts/interest/track';

const axis = (i: number) => Array.from({ length: MODEL_DIMENSIONS }, (_, n) => (n === i ? 1 : 0));
const dot = (a: number[], b: number[]) => a.reduce((sum, x, i) => sum + x * b[i], 0);
const T0 = 1_000_000;
/** What the profile holds along one axis, over all its interests. */
const along = (profile: InterestProfile | null, i: number) =>
	(profile?.interests ?? []).reduce((sum, interest) => sum + interest.vector[i], 0);
const BUDGET = 30;

function learn(history: [Parameters<typeof applySignal>[1], number][]) {
	let profile: InterestProfile | null = null;

	for (const [signal, at] of history) {
		profile = applySignal(profile, signal, axis(at), MODEL_ID, T0);
	}

	return profile;
}

test.describe('interest profile', () => {
	test('a signal adds the post vector scaled by its weight', () => {
		const profile = applySignal(null, 'reply', axis(5), MODEL_ID, T0);

		expect(along(profile, 5)).toBe(1.5);
		expect(profile.interests).toHaveLength(1);
	});

	test('undoing a like takes back exactly what it added', () => {
		const liked = applySignal(null, 'like', axis(5), MODEL_ID, T0);
		const undone = applySignal(liked, 'unlike', axis(5), MODEL_ID, T0);

		expect(undone.interests).toHaveLength(0);
	});

	test('old interest fades by half every half-life', () => {
		const profile = applySignal(null, 'like', axis(5), MODEL_ID, T0);
		const later = applySignal(profile, 'like', axis(6), MODEL_ID, T0 + HALF_LIFE_MS);

		expect(along(later, 5)).toBeCloseTo(0.5);
		expect(along(later, 6)).toBeCloseTo(1);
	});

	test('a profile of another model is dropped, never mixed', () => {
		const old = applySignal(null, 'like', axis(5), 'other-model', T0);
		const next = applySignal(old, 'like', axis(6), MODEL_ID, T0);

		expect(along(next, 5)).toBe(0);
		expect(next.modelID).toBe(MODEL_ID);
	});

	test('there is no query until there is enough evidence, then it is a unit vector', () => {
		const weak = learn([
			['like', 1],
			['like', 1],
		]);
		expect(queryPlan(weak, T0, BUDGET)).toBeNull();
		expect(queryPlan(null, T0, BUDGET)).toBeNull();

		const strong = learn(Array.from({ length: Math.ceil(MIN_STRENGTH) }, () => ['like', 1]));
		const [query] = queryPlan(strong, T0, BUDGET)!;
		expect(Math.hypot(...query.vector)).toBeCloseTo(1);
		expect(query.vector[1]).toBeCloseTo(1);
		expect(query.limit).toBe(BUDGET);
	});

	test('evidence that has faded away no longer makes a query', () => {
		const strong = learn(Array.from({ length: 4 }, () => ['like', 1]));

		expect(queryPlan(strong, T0, BUDGET)).not.toBeNull();
		expect(queryPlan(strong, T0 + 10 * HALF_LIFE_MS, BUDGET)).toBeNull();
	});

	test('different histories give different queries', () => {
		const [music] = queryPlan(
			learn(Array.from({ length: 4 }, () => ['like', 10])),
			T0,
			BUDGET,
		)!;
		const [food] = queryPlan(learn(Array.from({ length: 4 }, () => ['like', 20])), T0, BUDGET)!;

		expect(dot(music.vector, music.vector)).toBeCloseTo(1);
		expect(dot(music.vector, food.vector)).toBeCloseTo(0);
	});
});

const from = (postID: string, authorID = 'author', isOwn = false): PostSource => ({
	postID,
	authorID,
	isOwn,
});

/** Several themes at once: axes 10, 20, 30 are unrelated themes, each with `count` likes. */
const likes = (themes: [number, number][]) =>
	learn(
		themes.flatMap(([axisIndex, count]) =>
			Array.from({ length: count }, () => ['like', axisIndex] as ['like', number]),
		),
	);

test.describe('several interests', () => {
	test('two unrelated themes stay two interests, not an average between them', () => {
		const profile = likes([
			[10, 4],
			[20, 4],
		]);
		const plan = queryPlan(profile, T0, BUDGET)!;

		expect(profile!.interests).toHaveLength(2);
		expect(plan).toHaveLength(2);
		expect(plan.map((q) => q.vector.findIndex((x) => x > 0.99)).sort()).toEqual([10, 20]);
	});

	test('posts about one theme join one interest', () => {
		const near = (tilt: number) => axis(10).map((x, i) => (i === 11 ? tilt : x));
		let profile: InterestProfile | null = null;

		for (const tilt of [0, 0.2, 0.4]) {
			profile = applySignal(profile, 'like', near(tilt), MODEL_ID, T0);
		}

		expect(profile!.interests).toHaveLength(1);
	});

	test('the results are shared by strength, but a rare theme still gets its minimum', () => {
		const plan = queryPlan(
			likes([
				[10, 12],
				[20, 3],
			]),
			T0,
			BUDGET,
		)!;
		const limitOf = (axisIndex: number) => plan.find((q) => q.vector[axisIndex] > 0.99)!.limit;

		expect(plan.reduce((sum, q) => sum + q.limit, 0)).toBe(BUDGET);
		expect(limitOf(10)).toBeGreaterThan(limitOf(20));
		expect(limitOf(20)).toBeGreaterThanOrEqual(3);
	});

	test('a single like of a distant theme is a hunch: it gets a few results, not a full share', () => {
		const plan = queryPlan(
			likes([
				[10, 6],
				[20, 1],
			]),
			T0,
			BUDGET,
		)!;
		const hunch = plan.find((q) => !q.active)!;

		expect(plan.filter((q) => q.active)).toHaveLength(1);
		expect(hunch.vector[20]).toBeCloseTo(1);
		expect(hunch.limit).toBeLessThan(plan.find((q) => q.active)!.limit);
		expect(plan.reduce((sum, q) => sum + q.limit, 0)).toBe(BUDGET);
	});

	test('a hunch grows into an interest with more evidence', () => {
		const grown = likes([
			[10, 6],
			[20, Math.ceil(ACTIVE_AT)],
		]);

		expect(queryPlan(grown, T0, BUDGET)!.every((q) => q.active)).toBe(true);
	});

	test('one author cannot make an interest of their own in a day', () => {
		let profile = likes([[10, 6]]);

		for (let i = 0; i < 20; i++) {
			profile = applySignal(profile, 'like', axis(20), MODEL_ID, T0, from(`x${i}`, 'pusher'));
		}

		const plan = queryPlan(profile, T0, BUDGET)!;
		expect(plan.some((q) => q.active && q.vector[20] > 0.99)).toBe(false);
	});

	test('the number of interests stays bounded; the weakest goes first', () => {
		let profile: InterestProfile | null = likes([[0, 5]]);

		for (let n = 1; n <= MAX_INTERESTS + 3; n++) {
			profile = applySignal(profile, 'like', axis(n), MODEL_ID, T0);
		}

		expect(profile!.interests).toHaveLength(MAX_INTERESTS);
		expect(along(profile, 0)).toBeCloseTo(5);
	});

	test('a profile saved with one vector becomes one interest', () => {
		const old = { modelID: MODEL_ID, vector: axis(4), updatedAt: T0 };
		const profile = toProfile(old)!;

		expect(profile.interests).toHaveLength(1);
		expect(along(profile, 4)).toBe(1);
		expect(toProfile({ modelID: MODEL_ID, updatedAt: T0, vector: [1] })).toBeNull();
		expect(toProfile(null)).toBeNull();
	});
});

const post = (postID: string) => ({ postID }) as unknown as Parameters<typeof mixPage>[1][number];
const ids = (prefix: string, count: number) =>
	Array.from({ length: count }, (_, n) => post(`${prefix}${n}`));

test.describe('mixing the page', () => {
	test('the newest posts take their share, the interests share the rest', () => {
		const page = mixPage([ids('a', 20), ids('b', 10)], ids('r', 20)).map((p) => p.postID);
		const first = page.slice(0, 30);

		expect(first.filter((id) => id.startsWith('r')).length).toBe(
			Math.floor(30 * CHRONOLOGICAL_SHARE),
		);
		// a:b are asked for 2:1 among the interest posts
		const a = first.filter((id) => id.startsWith('a')).length;
		const b = first.filter((id) => id.startsWith('b')).length;
		expect(a).toBeGreaterThan(b);
		expect(b).toBeGreaterThan(0);
	});

	test('a post found twice appears once, and a dry source is replaced by the others', () => {
		const shared = post('same');
		const page = mixPage(
			[[shared, post('a1')], [shared]],
			[shared, post('r1'), post('r2')],
		).map((p) => p.postID);

		expect(page.filter((id) => id === 'same')).toHaveLength(1);
		expect(new Set(page)).toEqual(new Set(['same', 'a1', 'r1', 'r2']));
	});

	test('with nothing from the interests it is the chronological list', () => {
		expect(mixPage([[], []], ids('r', 5)).map((p) => p.postID)).toEqual([
			'r0',
			'r1',
			'r2',
			'r3',
			'r4',
		]);
	});
});

test.describe('limits on what one post or author can add', () => {
	test('a post counts once per kind of signal', () => {
		const once = applySignal(null, 'view', axis(5), MODEL_ID, T0, from('p1'));
		const again = applySignal(once, 'view', axis(5), MODEL_ID, T0 + 1000, from('p1'));

		expect(again).toBe(once);

		const liked = applySignal(once, 'like', axis(5), MODEL_ID, T0, from('p1'));
		expect(along(liked, 5)).toBeCloseTo(1.1);
	});

	test('one author adds at most the daily cap, however many posts they have', () => {
		let profile: InterestProfile | null = null;

		for (const id of ['p1', 'p2', 'p3', 'p4']) {
			profile = applySignal(profile, 'like', axis(5), MODEL_ID, T0, from(id));
		}

		expect(along(profile, 5)).toBeCloseTo(AUTHOR_DAILY_CAP);
	});

	test('the cap is shared between signal kinds and trims the last signal to fit', () => {
		const liked = applySignal(null, 'like', axis(5), MODEL_ID, T0, from('p1'));
		const replied = applySignal(liked, 'reply', axis(5), MODEL_ID, T0, from('p2'));

		expect(along(replied, 5)).toBeCloseTo(AUTHOR_DAILY_CAP);
	});

	test('the cap is per author and opens again the next day', () => {
		const first = applySignal(null, 'reply', axis(5), MODEL_ID, T0, from('p1', 'a'));
		const other = applySignal(first, 'reply', axis(6), MODEL_ID, T0, from('p2', 'b'));
		expect(along(other, 6)).toBeCloseTo(1.5);

		const capped = applySignal(other, 'like', axis(7), MODEL_ID, T0, from('p3', 'a'));
		expect(along(capped, 7)).toBeCloseTo(AUTHOR_DAILY_CAP - 1.5);

		const next = applySignal(
			capped,
			'like',
			axis(8),
			MODEL_ID,
			T0 + AUTHOR_WINDOW_MS,
			from('p4', 'a'),
		);
		expect(along(next, 8)).toBeCloseTo(1);
	});

	test('your own posts are not limited by the author cap', () => {
		let profile: InterestProfile | null = null;

		for (const id of ['p1', 'p2', 'p3']) {
			profile = applySignal(profile, 'post', axis(5), MODEL_ID, T0, from(id, 'me', true));
		}

		expect(along(profile, 5)).toBeCloseTo(4.5);
	});

	test('no single author can switch the profile on alone', () => {
		let profile: InterestProfile | null = null;

		for (let i = 0; i < 50; i++) {
			profile = applySignal(profile, 'like', axis(5), MODEL_ID, T0, from(`p${i}`));
		}

		expect(queryPlan(profile, T0, BUDGET)).toBeNull();
	});

	test('an unlike only undoes a like that counted', () => {
		const nothing = applySignal(null, 'unlike', axis(5), MODEL_ID, T0, from('p1'));
		expect(nothing.interests).toHaveLength(0);

		const liked = applySignal(null, 'like', axis(5), MODEL_ID, T0, from('p1'));
		const undone = applySignal(liked, 'unlike', axis(5), MODEL_ID, T0, from('p1'));
		expect(undone.interests).toHaveLength(0);

		const relike = applySignal(undone, 'like', axis(5), MODEL_ID, T0, from('p1', 'author'));
		expect(along(relike, 5)).toBeCloseTo(1);
	});

	test('the list of what counted stays bounded', () => {
		let profile: InterestProfile | null = null;

		for (let i = 0; i < MAX_SEEN + 50; i++) {
			profile = applySignal(profile, 'view', axis(5), MODEL_ID, T0, from(`p${i}`, `a${i}`));
		}

		expect(profile!.seen).toHaveLength(MAX_SEEN);
	});
});

test.describe('tracking interactions', () => {
	test.afterEach(async () => {
		setEmbedder(null);
		await clearProfile('tracked');
	});

	test('signals are applied in turn, none lost to a race', async () => {
		setEmbedder(async () => axis(7));

		await Promise.all(
			Array.from({ length: 10 }, () =>
				trackInteraction('tracked', 'like', { text: 'a post' }, T0),
			),
		);

		expect(along(await loadProfile('tracked'), 7)).toBeCloseTo(10);
	});

	test('a post whose vector is known needs no model', async () => {
		setEmbedder(async () => {
			throw new Error('must not run');
		});

		await trackInteraction('tracked', 'post', { vector: axis(3), modelID: MODEL_ID }, T0);

		expect(along(await loadProfile('tracked'), 3)).toBe(1.5);
	});

	test('a missing model loses the signal quietly', async () => {
		setEmbedder(async () => {
			throw new Error('no wasm');
		});

		await trackInteraction('tracked', 'like', { text: 'a post' }, T0);

		expect(await loadProfile('tracked')).toBeNull();
	});
});

test.describe('matching a post to the interests', () => {
	const profile = () => {
		let result: InterestProfile | null = null;

		// Interest on axis 10 is strong (active), the one on axis 20 only a hunch.
		for (const [index, count] of [
			[10, 4],
			[20, 1],
		]) {
			for (let n = 0; n < count; n++) {
				result = applySignal(result, 'like', axis(index), MODEL_ID, T0);
			}
		}

		return result;
	};

	test('the closest interest comes first, with its strength rank and state', () => {
		const matches = matchInterests(profile(), axis(20), MODEL_ID, T0);

		expect(matches).toHaveLength(2);
		expect(matches[0]).toMatchObject({ rank: 2, state: 'hunch' });
		expect(matches[0].cosine).toBeCloseTo(1);
		expect(matches[1]).toMatchObject({ rank: 1, state: 'active' });
		expect(matches[1].cosine).toBeCloseTo(0);
	});

	test('a profile of another model, or none, matches nothing', () => {
		expect(matchInterests(profile(), axis(10), 'other-model', T0)).toEqual([]);
		expect(matchInterests(null, axis(10), MODEL_ID, T0)).toEqual([]);
	});
});

test.describe('naming interests', () => {
	const source = (postID: string, tags: string[]): PostSource => ({
		postID,
		authorID: `author-${postID}`,
		isOwn: false,
		tags,
	});

	test('hashtags of the posts that fed an interest are counted on it, most used first', () => {
		let profile: InterestProfile | null = null;

		for (const [id, tags] of [
			['a', ['cats']],
			['b', ['cats', 'kittens']],
			['c', ['cats']],
		] as const) {
			profile = applySignal(profile, 'like', axis(0), MODEL_ID, T0, source(id, [...tags]));
		}

		expect(profile?.interests[0].tags).toEqual({ cats: 3, kittens: 1 });
		expect(describeInterests(profile, MODEL_ID, T0)[0].tags).toEqual(['cats', 'kittens']);
	});

	test('a name given by the person survives more signals and an empty name takes it back', () => {
		let profile = applySignal(null, 'like', axis(0), MODEL_ID, T0, source('a', []));
		profile = renameInterest(profile, 0, '  My cats  ');
		expect(profile.interests[0].name).toBe('My cats');

		profile = applySignal(profile, 'like', axis(0), MODEL_ID, T0 + 1, source('b', []));
		expect(describeInterests(profile, MODEL_ID, T0 + 1)[0].name).toBe('My cats');

		expect(renameInterest(profile, 0, ' ').interests[0].name).toBeUndefined();
	});

	test('an interest is named after the nearest topics, and stays unnamed when none is near', () => {
		const topics = [
			{ id: 'cars' as const, vector: axis(0) },
			{ id: 'pets' as const, vector: axis(1) },
		];

		expect(guessTopics(axis(1), topics)).toEqual(['pets']);
		expect(guessTopics(axis(5), topics)).toEqual([]);
		expect(NAME_COSINE).toBeGreaterThan(0);
	});
});
