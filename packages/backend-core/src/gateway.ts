import { hostname } from 'node:os';
import type { FastifyInstance, FastifyServerOptions } from 'fastify';

/**
 * Fastify options for a service that sits behind the nginx gateway. The TCP peer is then always
 * the gateway; TRUST_PROXY=1 (hops to trust) makes `request.ip` the client it forwarded, which
 * the rate limits key on.
 */
export function gatewayServerOptions(): FastifyServerOptions {
	const trustedHops = Number(process.env.TRUST_PROXY);

	return {
		logger: true,
		// A function (not the number Fastify also accepts) because that is what these typings take.
		trustProxy: trustedHops > 0 ? (_address, hop) => hop < trustedHops : false,
	};
}

/**
 * Browsers reach the services through the gateway, so in production only the site's own origin
 * is allowed (CORS_ORIGINS, comma separated); unset (dev) reflects any origin.
 */
export function gatewayCorsOptions() {
	const allowedOrigins = process.env.CORS_ORIGINS?.split(',')
		.map((origin) => origin.trim())
		.filter(Boolean);

	return { origin: allowedOrigins?.length ? allowedOrigins : true, credentials: true };
}

/**
 * Names the replica in every answer (in a container the hostname is the container id): the first
 * thing to look at when one replica misbehaves, and what the gateway log prints.
 */
export function addReplicaHeader(app: FastifyInstance) {
	const replica = hostname();

	app.addHook('onSend', async (_request, reply) => {
		reply.header('x-replica', replica);
	});
}
