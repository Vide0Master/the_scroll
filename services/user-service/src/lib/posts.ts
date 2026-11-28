import { INTERNAL_TOKEN_HEADER } from '@the-scroll/backend-core';
import { config } from '../config/env';

/** Asks post-service to remove what an account left there. Throws when it cannot be done. */
export async function removeAuthorPosts(userID: string): Promise<void> {
	if (!config.internalApiToken) {
		throw new Error('INTERNAL_API_TOKEN is not set.');
	}

	const response = await fetch(
		`${config.internalPostServiceUrl}/internal/users/${encodeURIComponent(userID)}`,
		{
			method: 'DELETE',
			headers: { [INTERNAL_TOKEN_HEADER]: config.internalApiToken },
			// A long account has many posts to clear, one by one.
			signal: AbortSignal.timeout(60_000),
		},
	);

	if (!response.ok) {
		throw new Error(`post-service refused to remove the posts: status ${response.status}`);
	}
}

/** Accounts under a vector penalty (post-service decides); empty when it cannot be asked. */
export async function fetchPenalizedIDs(): Promise<string[]> {
	if (!config.internalApiToken) {
		return [];
	}

	try {
		const response = await fetch(`${config.internalPostServiceUrl}/internal/penalties/active`, {
			headers: { [INTERNAL_TOKEN_HEADER]: config.internalApiToken },
			signal: AbortSignal.timeout(3000),
		});
		const data = (await response.json()) as { userIDs?: string[] };

		return response.ok && Array.isArray(data.userIDs) ? data.userIDs : [];
	} catch {
		return [];
	}
}
