import { hostname } from 'node:os';
import Fastify, { FastifyInstance, FastifyPluginAsync, FastifyServerOptions } from 'fastify';
import fastifyCookie from '@fastify/cookie';
import fastifyCors from '@fastify/cors';
import { createAuthPlugin } from './plugins/auth';
import { BaseSessionUser } from './types/fastify';

export interface ServiceRouteGroup {
	prefix: string;
	plugin: FastifyPluginAsync;
}

export interface MicroserviceConfig {
	name: string;
	port: number;
	cookieSecret: string;
	validateSession?: (sessionID: string) => Promise<BaseSessionUser | null>;
	routes?: ServiceRouteGroup[];
	setup?: (app: FastifyInstance) => Promise<void> | void;
}

export async function createMicroservice(options: MicroserviceConfig) {
	// Behind the nginx gateway the TCP peer is always the gateway; TRUST_PROXY=1 (hops to trust)
	// makes `request.ip` the client it forwarded, which the rate limits key on.
	const trustedHops = Number(process.env.TRUST_PROXY);

	// Typed on its own: an inline conditional makes Fastify infer the HTTP/2 server.
	const serverOptions: FastifyServerOptions = {
		logger: true,
		// A function (not the number Fastify also accepts) because that is what these typings take.
		trustProxy: trustedHops > 0 ? (_address, hop) => hop < trustedHops : false,
	};
	const app = Fastify(serverOptions);

	// Browsers reach the services through the gateway, so in production only the site's own origin
	// is allowed (CORS_ORIGINS, comma separated); unset (dev) reflects any origin.
	const allowedOrigins = process.env.CORS_ORIGINS?.split(',')
		.map((origin) => origin.trim())
		.filter(Boolean);

	await app.register(fastifyCors, {
		origin: allowedOrigins?.length ? allowedOrigins : true,
		credentials: true,
	});

	// Which replica answered: in a container the hostname is the container id. Shown to whoever
	// debugs through the gateway, and the first thing to look at when one replica misbehaves.
	const replica = hostname();
	app.addHook('onSend', async (_request, reply) => {
		reply.header('x-replica', replica);
	});

	await app.register(fastifyCookie, {
		secret: options.cookieSecret,
	});

	if (options.validateSession) {
		const authPlugin = createAuthPlugin({
			validateSession: options.validateSession,
		});
		await app.register(authPlugin);
	}

	app.get('/health', async () => {
		return { status: 'ok', service: options.name, uptime: process.uptime() };
	});

	if (options.setup) {
		await options.setup(app);
	}

	if (options.routes) {
		for (const route of options.routes) {
			await app.register(route.plugin, { prefix: route.prefix });
		}
	}

	return {
		app,
		start: async () => {
			try {
				await app.listen({ port: options.port, host: '0.0.0.0' });
				console.log(`[${options.name}] running on port ${options.port}`);
			} catch (err) {
				app.log.error(err);
				process.exit(1);
			}
		},
	};
}
