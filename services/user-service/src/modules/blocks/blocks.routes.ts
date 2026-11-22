import { FastifyPluginAsync, FastifyReply } from 'fastify';
import { failResponse, okResponse } from '../../lib/response';
import {
	blockUser,
	getHiddenIDs,
	getRelationLists,
	muteUser,
	unblockUser,
	unmuteUser,
	type RelationResult,
} from './blocks.service';

function sendResult(reply: FastifyReply, result: RelationResult) {
	if (result === 'notFound') {
		return reply.code(404).send(failResponse('noUser', 'User not found.'));
	}

	if (result === 'self') {
		return reply.code(400).send(failResponse('self', 'You cannot do that to yourself.'));
	}

	return reply.code(200).send(okResponse());
}

// eslint-disable-next-line @typescript-eslint/naming-convention
type NameParams = { Params: { userName: string } };

/** Blocking and muting. Registered under /users. */
export const blocksRoutes: FastifyPluginAsync = async (fastify) => {
	const guard = { preHandler: [fastify.authenticate] };

	fastify.put<NameParams>('/:userName/block', guard, async (request, reply) =>
		sendResult(reply, await blockUser(request.user!.userID, request.params.userName)),
	);

	fastify.delete<NameParams>('/:userName/block', guard, async (request, reply) =>
		sendResult(reply, await unblockUser(request.user!.userID, request.params.userName)),
	);

	fastify.put<NameParams>('/:userName/mute', guard, async (request, reply) =>
		sendResult(reply, await muteUser(request.user!.userID, request.params.userName)),
	);

	fastify.delete<NameParams>('/:userName/mute', guard, async (request, reply) =>
		sendResult(reply, await unmuteUser(request.user!.userID, request.params.userName)),
	);

	// For post-service, which turns it into "leave these authors out" on every list it builds.
	fastify.get('/me/hidden-ids', guard, async (request, reply) =>
		reply.code(200).send({ userIDs: await getHiddenIDs(request.user!.userID) }),
	);

	fastify.get('/me/blocks', guard, async (request, reply) =>
		reply.code(200).send(okResponse(await getRelationLists(request.user!.userID))),
	);
};
