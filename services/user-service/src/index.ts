import process from 'node:process';
import { consumeEvents, EVENT_STREAMS, redisUrlFromEnv } from '@the-scroll/backend-core';
import { config } from './config/env';
import { buildApp } from './app';
import { verifyMailer } from './lib/mailer';
import { batchSchema } from './modules/notifications/internal.routes';
import { createNotification } from './modules/notifications/notifications.service';

async function start() {
	const app = await buildApp();

	try {
		await app.listen({ port: config.port, host: '0.0.0.0' });
		console.log(`Users service running on port ${config.port}`);
		// Same work as `POST /internal/notifications`, for what post-service queued in Redis.
		consumeEvents({
			redisUrl: redisUrlFromEnv(),
			stream: EVENT_STREAMS.notifications,
			group: 'user-service',
			handle: async (payload) => {
				const parsed = batchSchema.safeParse(payload);

				if (parsed.success) {
					await Promise.allSettled(
						parsed.data.items.map((item) => createNotification(item)),
					);
				}
			},
		});
		await verifyMailer((message) => app.log.info(message));
	} catch (err) {
		app.log.error(err);
		process.exit(1);
	}
}

start();
