import { createRealtimeHub, redisUrlFromEnv } from '@the-scroll/backend-core';

export { messageChannel, notificationChannel } from '@the-scroll/backend-core';

/** One hub per process; it shares events between instances through Redis when it is configured. */
export const hub = createRealtimeHub(redisUrlFromEnv());
