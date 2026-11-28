import { createEventPublisher, EVENT_STREAMS, redisUrlFromEnv } from '@the-scroll/backend-core';

export type MailKind = 'verification' | 'passwordReset' | 'emailChange';

const publisher = createEventPublisher(redisUrlFromEnv());

/**
 * Queues a mail for the mail worker. `queued: false` means Redis is absent or down, so nothing
 * will be sent. `refID` ties the worker's report back to the registration or account.
 */
export async function queueMail(kind: MailKind, to: string, url: string, refID?: string) {
	const queued = await publisher.publish(EVENT_STREAMS.mail, { kind, to, url, refID });

	return queued
		? { queued: true as const }
		: { queued: false as const, error: 'The mail queue is unavailable. Try again later.' };
}
