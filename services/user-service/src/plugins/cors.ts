import { FastifyPluginAsync } from 'fastify';
import fp from 'fastify-plugin';
import fastifyCors from '@fastify/cors';
import { gatewayCorsOptions } from '@the-scroll/backend-core';

const corsPlugin: FastifyPluginAsync = async (fastify) => {
	await fastify.register(fastifyCors, gatewayCorsOptions());
};

export default fp(corsPlugin);
