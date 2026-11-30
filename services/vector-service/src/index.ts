import 'dotenv/config';
import process from 'node:process';
import {
	consumeEvents,
	createMicroservice,
	EVENT_STREAMS,
	redisUrlFromEnv,
} from '@the-scroll/backend-core';
import { z } from 'zod';
import { deleteVector } from './lib/qdrant';
import { validateUserSessionViaService } from './lib/authValidator';
import { vectorRoutes } from './modules/vectors/vectors.routes';
import { internalRoutes } from './modules/internal/internal.routes';
import { apiDocs } from './openapi';

const port = Number(process.env.PORT_VECTOR_SERVICE);
const cookieSecret = process.env.USER_SERVICE_COOKIE_SECRET;

const usersPort = process.env.PORT_USERS_SERVICE || process.env.PORT_USER_SERVICE || 3001;
const userServiceUrl = process.env.INTERNAL_USER_SERVICE_URL || `http://127.0.0.1:${usersPort}`;

if (!port || Number.isNaN(port)) {
	throw new Error('PORT_VECTOR_SERVICE is undefined or invalid');
}

if (!cookieSecret) {
	throw new Error('USER_SERVICE_COOKIE_SECRET is undefined');
}

const service = await createMicroservice({
	docs: apiDocs,
	name: 'vector-service',
	port,
	cookieSecret,
	validateSession: (sessionID) => validateUserSessionViaService(sessionID, userServiceUrl),
	routes: [
		{ prefix: '/vectors', plugin: vectorRoutes },
		{ prefix: '/internal', plugin: internalRoutes },
	],
});

await service.start();

// post-service queues removals in Redis; deleting a pointer twice is harmless, so a failure is retried.
const removal = z.object({ postID: z.uuid() });

consumeEvents({
	redisUrl: redisUrlFromEnv(),
	stream: EVENT_STREAMS.vectorRemoved,
	group: 'vector-service',
	handle: async (payload) => {
		const parsed = removal.safeParse(payload);

		if (parsed.success) {
			await deleteVector(parsed.data.postID);
		}
	},
});
