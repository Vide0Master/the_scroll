/* eslint-disable @typescript-eslint/naming-convention -- keys are routes ("GET /posts/{id}"), status codes and media types */
import { statusDoc, type ApiDocs } from '@the-scroll/backend-core';

/** What realtime-service answers, keyed `METHOD /path`. */
export const apiDocs: ApiDocs = {
	'GET /notifications/stream': {
		summary: 'Live events for the signed-in account',
		description:
			'Server-sent events (`text/event-stream`), not JSON. `unread` once on every connect with the current counts, then `notification` and `message` events, and `message-edited`, `message-deleted`, `message-delivered`, `message-typing`; a comment ping keeps the connection open and the browser reconnects after 3 s.',
		tag: 'realtime',
		access: 'session',
	},
	...statusDoc,
};
