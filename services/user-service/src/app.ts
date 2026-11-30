import Fastify from 'fastify';
import {
	addReplicaHeader,
	addStatusRoute,
	createMediaUsageClient,
	gatewayServerOptions,
	registerOpenApi,
} from '@the-scroll/backend-core';
import cookiePlugin from './plugins/cookie';
import corsPlugin from './plugins/cors';
import authPlugin from './plugins/auth';
import { authRoutes } from './modules/auth/auth.routes';
import { accountRoutes } from './modules/account/account.routes';
import { usersRoutes } from './modules/users/users.routes';
import { adminRoutes } from './modules/admin/admin.routes';
import { followsRoutes } from './modules/follows/follows.routes';
import { blocksRoutes } from './modules/blocks/blocks.routes';
import { notificationsRoutes } from './modules/notifications/notifications.routes';
import { messagesRoutes } from './modules/messages/messages.routes';
import { internalRoutes } from './modules/notifications/internal.routes';
import { settingsRoutes } from './modules/settings/settings.routes';
import { config } from './config/env';
import { profileRoutes } from './modules/profile/profile.routes';
import { apiDocs } from './openapi';

export async function buildApp() {
	const fastify = Fastify(gatewayServerOptions());
	addReplicaHeader(fastify);
	await registerOpenApi(fastify, {
		service: 'user-service',
		title: 'user-service',
		docs: apiDocs,
	});

	addStatusRoute(fastify, 'user-service', config.internalApiToken);

	// The compose healthcheck and the gateway's view of whether a replica is up.
	fastify.get('/health', async () => ({
		status: 'ok',
		service: 'user-service',
		uptime: process.uptime(),
	}));

	const media = createMediaUsageClient({
		url: config.internalMediaServiceUrl,
		token: config.internalApiToken,
	});

	await fastify.register(corsPlugin);
	await fastify.register(cookiePlugin);
	await fastify.register(authPlugin);

	await fastify.register(authRoutes, { prefix: '/auth' });
	await fastify.register(adminRoutes, { prefix: '/users/admin' });
	await fastify.register(usersRoutes, { prefix: '/users' });
	await fastify.register(accountRoutes, { prefix: '/users', media });
	await fastify.register(followsRoutes, { prefix: '/users' });
	await fastify.register(blocksRoutes, { prefix: '/users' });
	await fastify.register(notificationsRoutes, { prefix: '/notifications' });
	await fastify.register(messagesRoutes, { prefix: '/messages' });
	await fastify.register(internalRoutes, { prefix: '/internal' });
	await fastify.register(settingsRoutes, { prefix: '/users' });
	await fastify.register(profileRoutes, { prefix: '/users', media });

	return fastify;
}
