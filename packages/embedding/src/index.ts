/**
 * The text a post's vector describes: its content plus each image's description, in order.
 * One function for the browser (computing the vector) and the server (verifying it), so neither
 * can drift from the other. Without descriptions the text is exactly `content` — unchanged.
 */
export function embeddingText(content: string, alts: readonly string[] = []): string {
	const descriptions = alts.map((alt) => alt.trim()).filter(Boolean);
	return descriptions.length === 0 ? content : [content, ...descriptions].join('\n').trim();
}

const encoder = new TextEncoder();

const byteToken = (byte: number) => `<0x${byte.toString(16).toUpperCase().padStart(2, '0')}>`;

/**
 * Normalises the text and spells every character the vocabulary has no piece for as its UTF-8
 * byte tokens (`<0xE6>`...). SentencePiece does this itself (byte fallback), the Unigram model of
 * the JS tokenizer does not and would give `<unk>`, so rare CJK characters and signs like `¿`
 * reached the student as a different input than in training. The byte tokens are ordinary pieces of
 * the vocabulary, so the tokenizer picks them up from the text. Normalising first is safe: the
 * tokenizer normalises again and the result does not change.
 */
export function spellUnknownChars(
	text: string,
	normalize: (text: string) => string,
	hasPiece: (piece: string) => boolean,
): string {
	let spelled = '';

	for (const char of normalize(text)) {
		spelled +=
			char === ' ' || hasPiece(char)
				? char
				: Array.from(encoder.encode(char), byteToken).join('');
	}

	return spelled;
}
