import { expect, test } from '@playwright/test';
import { embeddingText } from '../../../packages/embedding/src';

test.describe('embeddingText', () => {
	test('is exactly the content when there are no descriptions', () => {
		expect(embeddingText('hello')).toBe('hello');
		expect(embeddingText('hello', [])).toBe('hello');
		expect(embeddingText('hello', ['', '  '])).toBe('hello');
	});

	test('appends the descriptions in order, one per line', () => {
		expect(embeddingText('trip', ['a beach', '', 'a mountain'])).toBe(
			'trip\na beach\na mountain',
		);
	});

	test('an image-only post is its description', () => {
		expect(embeddingText('', ['a red bicycle'])).toBe('a red bicycle');
	});
});
