import { hostname } from 'node:os';
import { Redis } from 'ioredis';

/** Redis Streams the services talk over; one per kind of event, named after what it asks for. */
export const EVENT_STREAMS = {
	/** post-service -> user-service: `{ items }` as `POST /internal/notifications` takes them. */
	notifications: 'scroll:events:notifications',
	/** post-service -> vector-service: `{ postID }` whose vector pointer must go. */
	vectorRemoved: 'scroll:events:vector-removed',
	/** user-service -> mail-worker: `{ kind, to, url, refID? }` of a mail to send. */
	mail: 'scroll:events:mail',
	/** post-service (and others) -> user-service: `{ recipientID, text }` sent as the platform account. */
	systemMessages: 'scroll:events:system-messages',
} as const;

const STREAM_MAX_LENGTH = 10_000;
const READ_BLOCK_MS = 5_000;
/** A delivered but unacknowledged event is handed out again after this long. */
const RETRY_AFTER_MS = 30_000;
/** An event that failed this many times is dropped, so one bad event cannot loop forever. */
const MAX_DELIVERIES = 10;

/** Queues events for other services. */
export interface EventPublisher {
	/** True when the event is queued; false when Redis is absent or down, so the caller can fall back to HTTP. */
	publish(stream: string, payload: unknown): Promise<boolean>;
}

/**
 * Appends to a Redis Stream, which keeps the event until a consumer acknowledges it (unlike pub/sub,
 * an event published while the other service is down is still delivered when it comes back).
 */
export function createEventPublisher(redisUrl?: string): EventPublisher {
	let redis: Redis | null = null;

	return {
		async publish(stream, payload) {
			if (!redisUrl) {
				return false;
			}

			if (!redis) {
				redis = new Redis(redisUrl, { maxRetriesPerRequest: 1, commandTimeout: 1500 });
				redis.on('error', () => undefined);
			}

			try {
				await redis.xadd(
					stream,
					'MAXLEN',
					'~',
					STREAM_MAX_LENGTH,
					'*',
					'data',
					JSON.stringify(payload),
				);
				return true;
			} catch {
				return false;
			}
		},
	};
}

export interface EventConsumerOptions {
	redisUrl?: string;
	stream: string;
	/** One group per consuming service: instances of it share the events, other services get their own copy. */
	group: string;
	/**
	 * Handles one event. Throwing leaves it unacknowledged, so it is retried (the handler must be
	 * safe to repeat); returning, even for an invalid payload, acknowledges it.
	 */
	handle(payload: unknown): Promise<void>;
	log?: (message: string, error?: unknown) => void;
}

type StreamEntry = [id: string, fields: string[]];

/**
 * Reads a stream as a member of a consumer group and acknowledges what `handle` accepts. Events
 * left unacknowledged by a crashed instance are taken over after `RETRY_AFTER_MS`. Does nothing
 * without a Redis URL (the publisher then used HTTP). Returns a function that stops it.
 */
export function consumeEvents(options: EventConsumerOptions): () => Promise<void> {
	const { redisUrl, stream, group, handle } = options;
	const log =
		options.log ?? ((message, error) => console.warn(`[events] ${message}`, error ?? ''));

	if (!redisUrl) {
		return async () => undefined;
	}

	const name = `${hostname()}-${process.pid}`;
	const redis = new Redis(redisUrl, { maxRetriesPerRequest: null });
	redis.on('error', () => undefined);
	let stopped = false;

	const handleEntry = async ([id, fields]: StreamEntry) => {
		let payload: unknown;

		try {
			payload = JSON.parse(fields[fields.indexOf('data') + 1] ?? '');
		} catch {
			await redis.xack(stream, group, id);
			return;
		}

		try {
			await handle(payload);
			await redis.xack(stream, group, id);
		} catch (error) {
			log(`${stream}: ${id} failed, will be retried`, error);
		}
	};

	// Events handed out earlier and never acknowledged (this instance failed them, or another died).
	const retryStale = async () => {
		const pending = (await redis.xpending(
			stream,
			group,
			'IDLE',
			RETRY_AFTER_MS,
			'-',
			'+',
			20,
		)) as [id: string, consumer: string, idle: number, deliveries: number][];

		for (const [id, , , deliveries] of pending) {
			if (deliveries > MAX_DELIVERIES) {
				log(`${stream}: ${id} dropped after ${deliveries} deliveries`);
				await redis.xack(stream, group, id);
				continue;
			}

			const claimed = (await redis.xclaim(
				stream,
				group,
				name,
				RETRY_AFTER_MS,
				id,
			)) as StreamEntry[];

			for (const entry of claimed) {
				await handleEntry(entry);
			}
		}
	};

	const run = async () => {
		try {
			await redis.xgroup('CREATE', stream, group, '0', 'MKSTREAM');
		} catch (error) {
			// BUSYGROUP: the group exists already, which is the normal case after a restart.
			if (!String(error).includes('BUSYGROUP')) {
				log(`${stream}: cannot create the group`, error);
			}
		}

		while (!stopped) {
			try {
				await retryStale();

				const result = (await redis.xreadgroup(
					'GROUP',
					group,
					name,
					'COUNT',
					20,
					'BLOCK',
					READ_BLOCK_MS,
					'STREAMS',
					stream,
					'>',
				)) as [string, StreamEntry[]][] | null;

				for (const entry of result?.[0]?.[1] ?? []) {
					await handleEntry(entry);
				}
			} catch (error) {
				if (stopped) {
					return;
				}

				log(`${stream}: reading failed, trying again`, error);
				await new Promise((resolve) => setTimeout(resolve, 2000));
			}
		}
	};

	void run();

	return async () => {
		stopped = true;
		redis.disconnect();
	};
}
