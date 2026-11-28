import {
	EVENT_STREAMS,
	INTERNAL_TOKEN_HEADER,
	type EventPublisher,
} from '@the-scroll/backend-core';

export interface PostNotification {
	recipientID: string;
	actorID: string;
	type: 'REPLY' | 'MENTION' | 'LIKE' | 'REPOST';
	postID: string;
}

/** Tells user-service about things that happened to people because of a post. */
export interface Notifier {
	send(items: PostNotification[]): Promise<void>;
	/** A notice in the person's conversation list, from the platform account. */
	notice(recipientID: string, text: string): Promise<void>;
}

/**
 * Goes through the Redis event stream when there is one (user-service reads it, even after being
 * down for a while) and falls back to the internal HTTP route otherwise.
 *
 * Best effort by design: a post is already saved when this runs, and losing a notification is
 * better than failing (or slowing down) the post, so errors are only logged.
 */
export function createNotifier(options: {
	url: string;
	token?: string;
	events?: EventPublisher;
}): Notifier {
	const post = async (route: string, body: unknown) => {
		if (!options.token) {
			return;
		}

		try {
			const response = await fetch(`${options.url}/internal/${route}`, {
				method: 'POST',
				headers: {
					// eslint-disable-next-line @typescript-eslint/naming-convention
					'Content-Type': 'application/json',
					[INTERNAL_TOKEN_HEADER]: options.token,
				},
				body: JSON.stringify(body),
			});

			if (!response.ok) {
				console.error(`/internal/${route} was refused: status ${response.status}`);
			}
		} catch (error) {
			console.error(`Failed to reach /internal/${route}:`, error);
		}
	};

	return {
		async notice(recipientID, text) {
			const payload = { recipientID, text };

			if (!(await options.events?.publish(EVENT_STREAMS.systemMessages, payload))) {
				await post('system-messages', payload);
			}
		},

		async send(items) {
			if (items.length === 0) {
				return;
			}

			if (await options.events?.publish(EVENT_STREAMS.notifications, { items })) {
				return;
			}

			if (!options.token) {
				return;
			}

			try {
				const response = await fetch(`${options.url}/internal/notifications`, {
					method: 'POST',
					headers: {
						// eslint-disable-next-line @typescript-eslint/naming-convention
						'Content-Type': 'application/json',
						[INTERNAL_TOKEN_HEADER]: options.token,
					},
					body: JSON.stringify({ items }),
				});

				if (!response.ok) {
					console.error(`Notifications were refused: status ${response.status}`);
				}
			} catch (error) {
				console.error('Failed to send notifications:', error);
			}
		},
	};
}
