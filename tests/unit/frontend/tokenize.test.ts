import { expect, test } from '@playwright/test';
import { spellUnknownChars } from '../../../services/frontend-service/src/scripts/embedding/tokenize';

const known = new Set(['a', 'b', 'é', '‍']);
const spell = (text: string, normalize = (t: string) => t) =>
	spellUnknownChars(text, normalize, (piece) => known.has(piece));

test.describe('spellUnknownChars', () => {
	test('leaves known characters and spaces alone', () => {
		expect(spell('ab é')).toBe('ab é');
	});

	test('spells an unknown character as its UTF-8 bytes', () => {
		// ¿ is C2 BF, 慈 is E6 85 88 (a three-byte character).
		expect(spell('a¿b')).toBe('a<0xC2><0xBF>b');
		expect(spell('慈')).toBe('<0xE6><0x85><0x88>');
	});

	test('keeps an astral character in one piece of four bytes', () => {
		expect(spell('😀')).toBe('<0xF0><0x9F><0x98><0x80>');
	});

	test('decides on the normalised text', () => {
		// Full-width "ａ" normalises to "a", which the vocabulary has: no bytes.
		expect(spell('ａ', (t) => t.normalize('NFKC'))).toBe('a');
	});

	test('keeps a zero-width joiner that the vocabulary holds', () => {
		expect(spell('a‍b')).toBe('a‍b');
	});
});
