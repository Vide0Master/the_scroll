import 'dotenv/config';
import process from 'node:process';
import {
	createEventPublisher,
	createMediaUsageClient,
	createMicroservice,
	redisUrlFromEnv,
} from '@the-scroll/backend-core';
import { createNotifier } from './lib/notifier';
import { createVectorClient } from './lib/vectors';
import { validateUserSessionViaService } from './lib/authValidator';
import { postsRoutes } from './modules/posts/posts.routes';
import { internalRoutes } from './modules/internal/internal.routes';
import { apiDocs } from './openapi';

const port = Number(process.env.PORT_POSTS_SERVICE) || 3002;
const cookieSecret = process.env.USER_SERVICE_COOKIE_SECRET;

const usersPort = process.env.PORT_USERS_SERVICE || process.env.PORT_USER_SERVICE || 3001;
const userServiceUrl = process.env.INTERNAL_USER_SERVICE_URL || `http://127.0.0.1:${usersPort}`;

const media = createMediaUsageClient({
	url: process.env.INTERNAL_MEDIA_SERVICE_URL,
	token: process.env.INTERNAL_API_TOKEN,
});

const events = createEventPublisher(redisUrlFromEnv());

const notifier = createNotifier({
	url: userServiceUrl,
	token: process.env.INTERNAL_API_TOKEN,
	events,
});

const vectors = createVectorClient({
	url: process.env.INTERNAL_VECTOR_SERVICE_URL,
	token: process.env.INTERNAL_API_TOKEN,
	events,
});

if (!cookieSecret) {
	throw new Error('USER_SERVICE_COOKIE_SECRET is undefined');
}

const service = await createMicroservice({
	name: 'posts-service',
	port,
	cookieSecret,
	validateSession: async (sessionID) => {
		return validateUserSessionViaService(sessionID, userServiceUrl);
	},
	docs: apiDocs,
	routes: [
		{
			prefix: '/internal',
			plugin: async (instance) => {
				await instance.register(internalRoutes, {
					token: process.env.INTERNAL_API_TOKEN,
					media,
					vectors,
				});
			},
		},
		{
			prefix: '/posts',
			plugin: async (instance) => {
				await instance.register(postsRoutes, {
					userServiceUrl,
					internalToken: process.env.INTERNAL_API_TOKEN,
					media,
					notifier,
					vectors,
				});
			},
		},
	],
});

await service.start();
