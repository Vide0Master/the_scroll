import { FastifyPluginAsync } from 'fastify';
import {
	failResponse,
	okResponse,
	requireInternalToken,
	type MediaUsageClient,
} from '@the-scroll/backend-core';
import type { VectorClient } from '../../lib/vectors';
import { penalizedAuthorIDs } from '../penalties/penalties';
import { removeAuthorData } from '../posts/posts.service';

export interface InternalRoutesOptions {
	token: string | undefined;
	media: MediaUsageClient;
	vectors: VectorClient;
}

// Service-to-service only: mounted outside `/posts`, so the proxy never exposes it.
export const internalRoutes: FastifyPluginAsync<InternalRoutesOptions> = async (
	fastify,
	options,
) => {
	/** An account was deleted: its posts become "deleted" placeholders and its traces go. */
	// eslint-disable-next-line @typescript-eslint/naming-convention
	fastify.delete<{ Params: { userID: string } }>(
		'/users/:userID',
		{ preHandler: requireInternalToken(options.token) },
		async (request, reply) => {
			const { userID } = request.params;

			if (userID.length === 0 || userID.length > 64) {
				return reply.code(400).send(failResponse('malformedUserID', 'User id is invalid.'));
			}

			await removeAuthorData(userID, options.media, options.vectors);
			return reply.code(200).send(okResponse());
		},
	);
	// Who is under a penalty now; user-service leaves them out of search hints.
	fastify.get(
		'/penalties/active',
		{ preHandler: requireInternalToken(options.token) },
		async (_request, reply) =>
			reply.code(200).send(okResponse({ userIDs: [...(await penalizedAuthorIDs())] })),
	);
};
