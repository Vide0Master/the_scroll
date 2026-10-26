import { expect, test } from '@playwright/test';
import {
	embedPost,
	setEmbedder,
} from '../../../services/frontend-service/src/scripts/embedding/client';
import {
	MODEL_DIMENSIONS,
	MODEL_ID,
} from '../../../services/frontend-service/src/scripts/embedding/protocol';

const unit = () => Array.from({ length: MODEL_DIMENSIONS }, (_, i) => (i === 0 ? 1 : 0));

test.afterEach(() => setEmbedder(null));

test.describe('embedPost', () => {
	test('wraps a unit vector with the model id', async () => {
		setEmbedder(async () => unit());

		expect(await embedPost(' hello ')).toEqual({ modelID: MODEL_ID, vector: unit() });
	});

	test('sends the trimmed text as a passage', async () => {
		const seen: [string, string][] = [];
		setEmbedder(async (text, kind) => {
			seen.push([text, kind]);
			return unit();
		});

		await embedPost('  hi there ');
		expect(seen).toEqual([['hi there', 'passage']]);
	});

	test('has nothing to embed for a post without text', async () => {
		setEmbedder(async () => unit());

		expect(await embedPost('   ')).toBeNull();
	});

	test('drops output that is not a unit vector of the right size', async () => {
		setEmbedder(async () => unit().map((x) => x * 3));
		expect(await embedPost('text')).toBeNull();

		setEmbedder(async () => unit().slice(1));
		expect(await embedPost('text')).toBeNull();

		setEmbedder(async () => [...unit().slice(1), Number.NaN]);
		expect(await embedPost('text')).toBeNull();
	});

	test('never fails the post: an error or a slow model gives null', async () => {
		setEmbedder(async () => {
			throw new Error('no wasm');
		});
		expect(await embedPost('text')).toBeNull();

		setEmbedder(() => new Promise(() => undefined));
		expect(await embedPost('text', 20)).toBeNull();
	});
});
