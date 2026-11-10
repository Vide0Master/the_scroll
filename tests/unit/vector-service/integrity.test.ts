import { expect, test } from '@playwright/test';
import {
	createIntegrity,
	type IntegrityOptions,
} from '../../../services/vector-service/src/lib/integrity';
import {
	afterCheck,
	auditRate,
	NEW_ACCOUNT,
	type Reputation,
	type ReputationStore,
} from '../../../services/vector-service/src/lib/reputation';

const MODEL = 'm';
const TRUSTED: Reputation = { passedInARow: 20, failed: 0 };
const axis = (i: number) => Array.from({ length: 4 }, (_, k) => (k === i ? 1 : 0));

function setup(
	mode: IntegrityOptions['mode'],
	start: Reputation = NEW_ACCOUNT,
	overrides: Partial<IntegrityOptions> = {},
) {
	const calls = { embed: 0 };
	const saved = new Map<string, Reputation>([['a', start]]);
	const reputations: ReputationStore = {
		get: async (id) => saved.get(id) ?? NEW_ACCOUNT,
		set: async (id, value) => void saved.set(id, value),
	};
	const decide = createIntegrity({
		mode,
		minCosine: 0.9999,
		trustAfter: 20,
		trustedAuditRate: 0.05,
		verifiedModelID: MODEL,
		// The "server's own run" of any text is axis 0.
		embed: async () => (calls.embed++, axis(0)),
		reputations,
		random: () => 0.5,
		...overrides,
	});
	const submit = (vector: number[], extra: object = {}) =>
		decide({ modelID: MODEL, vector, text: 'hello', authorID: 'a', postID: 'p', ...extra });

	return { submit, saved, calls };
}

test.describe('audit rate and reputation', () => {
	const options = { trustAfter: 20, trustedAuditRate: 0.05 };

	test('everyone is fully checked until trust is earned', () => {
		expect(auditRate(NEW_ACCOUNT, options)).toBe(1);
		expect(auditRate({ passedInARow: 19, failed: 0 }, options)).toBe(1);
		expect(auditRate(TRUSTED, options)).toBe(0.05);
	});

	test('a failure starts the count over and is remembered', () => {
		expect(afterCheck(TRUSTED, false)).toEqual({ passedInARow: 0, failed: 1 });
		expect(afterCheck({ passedInARow: 3, failed: 2 }, true)).toEqual({
			passedInARow: 4,
			failed: 2,
		});
	});
});

test.describe('integrity decision', () => {
	test('an honest vector of a new account is verified and counts towards trust', async () => {
		const { submit, saved } = setup('enforce');

		expect(await submit(axis(0))).toEqual({ verdict: 'verified', index: true });
		expect(saved.get('a')).toEqual({ passedInARow: 1, failed: 0 });
	});

	test('a forged vector stays out of the index in enforce, and the account loses its count', async () => {
		const { submit, saved } = setup('enforce', { passedInARow: 5, failed: 0 });

		expect(await submit(axis(1))).toEqual({ verdict: 'rejected', index: false });
		expect(saved.get('a')).toEqual({ passedInARow: 0, failed: 1 });
	});

	test('shadow mode reports the forgery but still indexes', async () => {
		const { submit } = setup('shadow');

		expect(await submit(axis(1))).toEqual({ verdict: 'rejected', index: true });
	});

	test('a vector slightly off the recomputed one fails the tight threshold', async () => {
		const { submit } = setup('enforce');
		const tilted = [Math.cos(0.05), Math.sin(0.05), 0, 0]; // cosine 0.99875 < 0.9999

		expect((await submit(tilted)).verdict).toBe('rejected');
	});

	test('a trusted account is only sampled: not drawn means accepted without recomputing', async () => {
		const { submit, calls } = setup('enforce', TRUSTED);

		expect(await submit(axis(1))).toEqual({ verdict: 'unaudited', index: true });
		expect(calls.embed).toBe(0);
	});

	test('a trusted account that is drawn and forged loses trust', async () => {
		const { submit, saved } = setup('enforce', TRUSTED, { random: () => 0.01 });

		expect((await submit(axis(1))).verdict).toBe('rejected');
		expect(saved.get('a')?.passedInARow).toBe(0);
	});

	test('what cannot be checked is not indexed in enforce, and is in shadow', async () => {
		for (const [mode, indexed] of [
			['enforce', false],
			['shadow', true],
		] as const) {
			const { submit } = setup(mode);

			expect(await submit(axis(0), { modelID: 'other' })).toEqual({
				verdict: 'unverifiable',
				index: indexed,
			});
			expect((await submit(axis(0), { text: undefined })).index).toBe(indexed);
		}
	});

	test('a check that cannot run fails closed in enforce', async () => {
		const { submit } = setup('enforce', NEW_ACCOUNT, {
			embed: async () => {
				throw new Error('no weights');
			},
		});

		expect(await submit(axis(0))).toEqual({ verdict: 'error', index: false });
	});

	test('off does nothing', async () => {
		const { submit, calls } = setup('off');

		expect(await submit(axis(1))).toEqual({ verdict: 'off', index: true });
		expect(calls.embed).toBe(0);
	});
});

test.describe('repeats and counting', () => {
	test("a trusted account's repeated vector is checked even when the draw skips it", async () => {
		const seen = new Set<string>();
		const { submit, calls } = setup('enforce', TRUSTED, {
			isRepeat: async (v) => {
				const key = v.join();
				const repeat = seen.has(key);
				seen.add(key);
				return repeat;
			},
		});

		expect((await submit(axis(1))).verdict).toBe('unaudited');
		expect(calls.embed).toBe(0);

		const second = await submit(axis(1));
		expect(second).toEqual({ verdict: 'rejected', index: false });
		expect(calls.embed).toBe(1);
	});

	test('a repeat detector that fails does not block a post', async () => {
		const { submit } = setup('enforce', TRUSTED, {
			isRepeat: async () => {
				throw new Error('redis down');
			},
		});

		expect((await submit(axis(1))).verdict).toBe('unaudited');
	});

	test('every decision is counted once', async () => {
		const counted: string[] = [];
		const { submit } = setup('enforce', NEW_ACCOUNT, { count: (v) => void counted.push(v) });

		await submit(axis(0));
		await submit(axis(1));
		await submit(axis(0), { text: undefined });

		expect(counted).toEqual(['verified', 'rejected', 'unverifiable']);
	});
});
