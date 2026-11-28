import 'dotenv/config';
import process from 'node:process';
import { z } from 'zod';
import { consumeEvents, EVENT_STREAMS, redisUrlFromEnv } from '@the-scroll/backend-core';
import { sendMail, verifyMailer } from './mailer';

/**
 * Sends the mails user-service queued in Redis (registration link, password reset, new email) so
 * a slow SMTP server never holds a request, and retries a failed send. The outcome of a
 * registration or email-change mail is reported back to user-service, which owns that state.
 */
const token = process.env.INTERNAL_API_TOKEN ?? '';
const userUrl =
	process.env.INTERNAL_USER_SERVICE_URL ?? `http://127.0.0.1:${process.env.PORT_USERS_SERVICE}`;
const ATTEMPTS = 3;
const RETRY_DELAYS_MS = [2000, 6000];

const mailSchema = z.object({
	kind: z.enum(['verification', 'passwordReset', 'emailChange']),
	to: z.string().min(3).max(320),
	url: z.string().url().max(2048),
	/** Registration id or account id the result belongs to; not needed for a password reset. */
	refID: z.string().max(64).optional(),
});

async function report(kind: string, refID: string, ok: boolean, error?: string) {
	const response = await fetch(`${userUrl}/internal/mail-result`, {
		method: 'POST',
		// eslint-disable-next-line @typescript-eslint/naming-convention
		headers: { 'content-type': 'application/json', 'x-internal-token': token },
		body: JSON.stringify({ kind, refID, ok, error }),
		signal: AbortSignal.timeout(10_000),
	});

	// Throwing hands the event back to the queue, so a restarting user-service still hears the result.
	if (!response.ok) {
		throw new Error(`mail-result answered ${response.status}`);
	}
}

if (!token) {
	throw new Error('INTERNAL_API_TOKEN is undefined');
}

await verifyMailer((message) => console.log(`[mail] ${message}`));

consumeEvents({
	redisUrl: redisUrlFromEnv(),
	stream: EVENT_STREAMS.mail,
	group: 'mail-worker',
	handle: async (payload) => {
		const parsed = mailSchema.safeParse(payload);

		if (!parsed.success) {
			return;
		}

		const { kind, to, url, refID } = parsed.data;
		let result = await sendMail(kind, to, url);

		for (let attempt = 1; !result.ok && attempt < ATTEMPTS; attempt++) {
			await new Promise((resolve) => setTimeout(resolve, RETRY_DELAYS_MS[attempt - 1]));
			result = await sendMail(kind, to, url);
		}

		if (refID && kind !== 'passwordReset') {
			await report(kind, refID, result.ok, result.error);
		}
	},
});

console.log('[mail] worker started');
