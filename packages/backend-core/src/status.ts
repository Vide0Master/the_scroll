import { hostname } from 'node:os';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import type { FastifyInstance } from 'fastify';
import type { ReplicaStatus } from '@the-scroll/types';
import { requireInternalToken } from './internalAuth';

let sseConnections = 0;

/** Call when a server-sent-events stream opens; the returned function when it closes. */
export function trackSseConnection(): () => void {
	sseConnections += 1;
	let closed = false;

	return () => {
		if (!closed) {
			closed = true;
			sseConnections -= 1;
		}
	};
}

/**
 * Adds `GET /internal/status` (token) with this replica's load. Counters are per process, so the
 * aggregator asks every replica and shows them separately. Requests per minute is a ring of 60
 * one-second buckets; `/internal/status` itself is not counted.
 */
export function addStatusRoute(app: FastifyInstance, service: string, token: string | undefined) {
	const replica = hostname();
	const lag = monitorEventLoopDelay({ resolution: 20 });
	const buckets = new Array<number>(60).fill(0);
	let lastSecond = Math.floor(Date.now() / 1000);
	let inFlight = 0;

	lag.enable();

	// Zero the buckets of every second that passed without a request.
	const advance = () => {
		const now = Math.floor(Date.now() / 1000);

		for (let s = lastSecond + 1; s <= Math.min(now, lastSecond + 60); s++) {
			buckets[s % 60] = 0;
		}

		lastSecond = now;
	};

	app.addHook('onRequest', async (request) => {
		if (request.url.startsWith('/internal/status')) {
			return;
		}

		advance();
		buckets[lastSecond % 60] += 1;
		inFlight += 1;
		request.raw.once('close', () => {
			inFlight -= 1;
		});
	});

	app.get(
		'/internal/status',
		{ preHandler: [requireInternalToken(token)] },
		async (): Promise<ReplicaStatus> => {
			advance();
			const mean = lag.mean / 1e6;
			lag.reset();

			return {
				service,
				replica,
				uptimeSeconds: Math.round(process.uptime()),
				inFlight,
				requestsLastMinute: buckets.reduce((sum, n) => sum + n, 0),
				sseConnections,
				eventLoopLagMs: Number.isFinite(mean) ? Math.round(mean * 10) / 10 : 0,
				memoryMB: Math.round(process.memoryUsage().rss / 1048576),
			};
		},
	);
}
