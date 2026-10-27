import { expect, test } from '@playwright/test';
import { setEmbedder } from '../../../services/frontend-service/src/scripts/embedding/client';
import {
	MODEL_DIMENSIONS,
	MODEL_ID,
} from '../../../services/frontend-service/src/scripts/embedding/protocol';
import {
	HALF_LIFE_MS,
	MIN_STRENGTH,
	applySignal,
	queryVector,
	type InterestProfile,
} from '../../../services/frontend-service/src/scripts/interest/profile';
import {
	clearProfile,
	loadProfile,
} from '../../../services/frontend-service/src/scripts/interest/store';
import { trackInteraction } from '../../../services/frontend-service/src/scripts/interest/track';

const axis = (i: number) => Array.from({ length: MODEL_DIMENSIONS }, (_, n) => (n === i ? 1 : 0));
const dot = (a: number[], b: number[]) => a.reduce((sum, x, i) => sum + x * b[i], 0);
const T0 = 1_000_000;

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

		expect(profile.vector[5]).toBe(1.5);
		expect(profile.vector.filter((x) => x !== 0)).toHaveLength(1);
	});

	test('undoing a like takes back exactly what it added', () => {
		const liked = applySignal(null, 'like', axis(5), MODEL_ID, T0);
		const undone = applySignal(liked, 'unlike', axis(5), MODEL_ID, T0);

		expect(undone.vector.every((x) => Math.abs(x) < 1e-12)).toBe(true);
	});

	test('old interest fades by half every half-life', () => {
		const profile = applySignal(null, 'like', axis(5), MODEL_ID, T0);
		const later = applySignal(profile, 'like', axis(6), MODEL_ID, T0 + HALF_LIFE_MS);

		expect(later.vector[5]).toBeCloseTo(0.5);
		expect(later.vector[6]).toBeCloseTo(1);
	});

	test('a profile of another model is dropped, never mixed', () => {
		const old = applySignal(null, 'like', axis(5), 'other-model', T0);
		const next = applySignal(old, 'like', axis(6), MODEL_ID, T0);

		expect(next.vector[5]).toBe(0);
		expect(next.modelID).toBe(MODEL_ID);
	});

	test('there is no query until there is enough evidence, then it is a unit vector', () => {
		const weak = learn([
			['like', 1],
			['like', 1],
		]);
		expect(queryVector(weak, T0)).toBeNull();
		expect(queryVector(null, T0)).toBeNull();

		const strong = learn(Array.from({ length: Math.ceil(MIN_STRENGTH) }, () => ['like', 1]));
		const query = queryVector(strong, T0)!;
		expect(Math.hypot(...query)).toBeCloseTo(1);
		expect(query[1]).toBeCloseTo(1);
	});

	test('evidence that has faded away no longer makes a query', () => {
		const strong = learn(Array.from({ length: 4 }, () => ['like', 1]));

		expect(queryVector(strong, T0)).not.toBeNull();
		expect(queryVector(strong, T0 + 10 * HALF_LIFE_MS)).toBeNull();
	});

	test('different histories give different queries', () => {
		const music = queryVector(learn(Array.from({ length: 4 }, () => ['like', 10])), T0)!;
		const food = queryVector(learn(Array.from({ length: 4 }, () => ['like', 20])), T0)!;

		expect(dot(music, music)).toBeCloseTo(1);
		expect(dot(music, food)).toBeCloseTo(0);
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

		expect((await loadProfile('tracked'))!.vector[7]).toBeCloseTo(10);
	});

	test('a post whose vector is known needs no model', async () => {
		setEmbedder(async () => {
			throw new Error('must not run');
		});

		await trackInteraction('tracked', 'post', { vector: axis(3), modelID: MODEL_ID }, T0);

		expect((await loadProfile('tracked'))!.vector[3]).toBe(1.5);
	});

	test('a missing model loses the signal quietly', async () => {
		setEmbedder(async () => {
			throw new Error('no wasm');
		});

		await trackInteraction('tracked', 'like', { text: 'a post' }, T0);

		expect(await loadProfile('tracked')).toBeNull();
	});
});
