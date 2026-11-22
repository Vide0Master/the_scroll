import { INTERNAL_TOKEN_HEADER } from '@the-scroll/backend-core';

/**
 * Ids of the accounts whose posts the session user should not see in lists (blocked, muted, or
 * having blocked them), from user-service. Best effort: when it cannot be asked the lists are
 * shown unfiltered rather than not at all.
 */
export async function fetchHiddenIDs(
	userServiceUrl: string,
	sessionToken: string,
): Promise<string[]> {
	try {
		const response = await fetch(`${userServiceUrl}/users/me/hidden-ids`, {
			headers: { cookie: `accessToken=${sessionToken}` },
		});

		if (!response.ok) {
			return [];
		}

		const data = (await response.json()) as { userIDs?: string[] };
		return Array.isArray(data.userIDs) ? data.userIDs : [];
	} catch (error) {
		console.error('Failed to load the hidden accounts:', error);
		return [];
	}
}

/** Whether one of the two accounts blocked the other. Fails open: an error says "no". */
export async function isBlockedBetween(
	userServiceUrl: string,
	token: string | undefined,
	a: string,
	b: string,
): Promise<boolean> {
	if (!token) {
		return false;
	}

	try {
		const response = await fetch(
			`${userServiceUrl}/internal/blocks/check?a=${encodeURIComponent(a)}&b=${encodeURIComponent(b)}`,
			{ headers: { [INTERNAL_TOKEN_HEADER]: token } },
		);

		if (!response.ok) {
			return false;
		}

		return ((await response.json()) as { isBlocked?: boolean }).isBlocked === true;
	} catch (error) {
		console.error('Failed to check for a block:', error);
		return false;
	}
}
