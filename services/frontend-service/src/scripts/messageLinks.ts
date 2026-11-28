export type InternalLink =
	| { kind: 'post'; postID: string }
	| { kind: 'profile'; userName: string }
	| { kind: 'search'; query: string }
	| { kind: 'hashtag'; tag: string };

/**
 * What a message is, when its whole text is one link to this site (a post, a profile, a search or
 * a hashtag page): the client then shows a card instead of the bare link. Any other text, another
 * origin or an unknown path gives null and the message stays ordinary.
 */
export function parseInternalLink(text: string, origin: string): InternalLink | null {
	const trimmed = text.trim();

	if (!trimmed || /\s/.test(trimmed)) {
		return null;
	}

	let url: URL;

	try {
		url = new URL(trimmed, origin);
	} catch {
		return null;
	}

	// Only this site's own origin; a relative path counts as written for it.
	if (url.origin !== new URL(origin).origin) {
		return null;
	}

	const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponentSafe);
	const [first, second] = parts;

	if (parts.length === 2 && second) {
		if (first === 'post') {
			return { kind: 'post', postID: second };
		}

		if (first === 'u') {
			return { kind: 'profile', userName: second };
		}

		if (first === 'hashtag') {
			return { kind: 'hashtag', tag: second.toLowerCase() };
		}
	}

	if (parts.length === 1 && first === 'search') {
		const query = url.searchParams.get('q')?.trim();
		return query ? { kind: 'search', query } : null;
	}

	return null;
}

function decodeURIComponentSafe(part: string): string {
	try {
		return decodeURIComponent(part);
	} catch {
		return part;
	}
}
