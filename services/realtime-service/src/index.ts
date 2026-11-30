import 'dotenv/config';
import process from 'node:process';
import {
	createMicroservice,
	createRealtimeHub,
	INTERNAL_TOKEN_HEADER,
	messageChannel,
	notificationChannel,
	redisUrlFromEnv,
	trackSseConnection,
} from '@the-scroll/backend-core';
import type { Types } from '@the-scroll/types';
import { apiDocs } from './openapi';

/**
 * Holds the browsers' server-sent-event connections, so long-lived streams never compete with
 * request handling in user-service and can be scaled on their own. It owns no data: events come
 * from the Redis hub, the first `unread` counts from user-service.
 */
const port = Number(process.env.PORT_REALTIME_SERVICE ?? 3025);
const cookieSecret = process.env.USER_SERVICE_COOKIE_SECRET;
const token = process.env.INTERNAL_API_TOKEN ?? '';
const usersPort = process.env.PORT_USERS_SERVICE || 3001;
const userServiceUrl = process.env.INTERNAL_USER_SERVICE_URL || `http://127.0.0.1:${usersPort}`;
const KEEP_ALIVE_MS = 25_000;

if (!cookieSecret) {
	throw new Error('USER_SERVICE_COOKIE_SECRET is undefined');
}

const hub = createRealtimeHub(redisUrlFromEnv());

async function unreadCounts(userID: string) {
	const response = await fetch(
		`${userServiceUrl}/internal/unread/${encodeURIComponent(userID)}`,
		{
			headers: { [INTERNAL_TOKEN_HEADER]: token },
			signal: AbortSignal.timeout(5000),
		},
	);

	return response.ok ? ((await response.json()) as object) : {};
}

const service = await createMicroservice({
	docs: apiDocs,
	name: 'realtime-service',
	port,
	cookieSecret,
	// Same check as media-service: user-service says whose session the cookie is.
	validateSession: async (sessionID) => {
		try {
			const response = await fetch(`${userServiceUrl}/users/me`, {
				headers: { cookie: `accessToken=${sessionID}` },
				signal: AbortSignal.timeout(5000),
			});
			const data = (await response.json()) as Types['api']['auth']['user']['res'];

			return response.ok && data.userData
				? {
						userID: data.userData.userID,
						userName: data.userData.userName,
						visibleName: data.userData.visibleName,
					}
				: null;
		} catch {
			return null;
		}
	},
	routes: [
		{
			prefix: '/notifications',
			plugin: async (fastify) => {
				/**
				 * `unread` once on connect (the current counts), then a `notification` or `message` per
				 * new one. The browser reconnects by itself, which re-sends the counts and heals any gap.
				 */
				fastify.get(
					'/stream',
					{ preHandler: [fastify.authenticate] },
					async (request, reply) => {
						const userID = request.userID!;

						reply.hijack();
						const response = reply.raw;
						response.writeHead(200, {
							// eslint-disable-next-line @typescript-eslint/naming-convention
							'Content-Type': 'text/event-stream',
							// eslint-disable-next-line @typescript-eslint/naming-convention
							'Cache-Control': 'no-cache, no-transform',
							// eslint-disable-next-line @typescript-eslint/naming-convention
							Connection: 'keep-alive',
							// Tells reverse proxies not to buffer the stream.
							// eslint-disable-next-line @typescript-eslint/naming-convention
							'X-Accel-Buffering': 'no',
						});

						const send = (event: string, data: unknown) => {
							response.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
						};

						response.write('retry: 3000\n\n');
						const untrack = trackSseConnection();
						const unsubscribe = await hub.subscribe(
							notificationChannel(userID),
							(payload) => send('notification', payload),
						);
						// Direct messages ride the same connection, so the browser keeps just one open.
						const unsubscribeMessages = await hub.subscribe(
							messageChannel(userID),
							// A new message has no `event`; edits, deletes, delivery and typing name theirs.
							(payload) =>
								send(
									typeof payload === 'object' && payload && 'event' in payload
										? `message-${String(payload.event)}`
										: 'message',
									payload,
								),
						);
						send('unread', await unreadCounts(userID).catch(() => ({})));

						// A comment line now and then keeps idle connections from being closed on the way.
						const keepAlive = setInterval(
							() => response.write(': ping\n\n'),
							KEEP_ALIVE_MS,
						);

						request.raw.on('close', () => {
							untrack();
							clearInterval(keepAlive);
							unsubscribe();
							unsubscribeMessages();
						});
					},
				);
			},
		},
	],
});

await service.start();
