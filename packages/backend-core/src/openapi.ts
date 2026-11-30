/* eslint-disable @typescript-eslint/naming-convention -- keys are routes ("GET /posts/{id}"), status codes and media types */
import { writeFileSync } from 'node:fs';
import process from 'node:process';
import type { FastifyInstance } from 'fastify';
import swagger from '@fastify/swagger';

type Schema = Record<string, unknown>;

/**
 * Who may call a route; fills the security and the standard error answers of the document.
 * `internal` routes need the shared service token and are not reachable through the gateway.
 */
export type RouteAccess = 'public' | 'session' | 'moderator' | 'admin' | 'internal';

export interface RouteDoc {
	summary: string;
	description?: string;
	tag: string;
	access: RouteAccess;
	/** Query string parameters: name to a short description; a trailing `?` marks optional. */
	query?: Record<string, string>;
	/** JSON schema of the request body, only where the route reads one. */
	body?: Schema;
	/** What the success answer carries beside `success: true`. */
	returns?: Schema;
	/** For the few routes whose answer is not wrapped in `{ success }`: the whole answer. */
	raw?: Schema;
	/** Extra status codes with their meaning (400/401/403/429 are added from `access`). */
	errors?: Record<number, string>;
}

/** Documentation of one service, keyed by `METHOD /path` with `{param}` placeholders as in OpenAPI. */
export type ApiDocs = Record<string, RouteDoc>;

const GATEWAY_PREFIX = '/api';

/** Short builders so a service's route table reads as a table, not as JSON. */
export const s = {
	str: (description?: string, extra: Schema = {}): Schema => ({
		type: 'string',
		description,
		...extra,
	}),
	int: (description?: string, extra: Schema = {}): Schema => ({
		type: 'integer',
		description,
		...extra,
	}),
	num: (description?: string): Schema => ({ type: 'number', description }),
	bool: (description?: string): Schema => ({ type: 'boolean', description }),
	uuid: (description?: string): Schema => ({ type: 'string', format: 'uuid', description }),
	arr: (items: Schema, description?: string): Schema => ({ type: 'array', items, description }),
	oneOf: (values: readonly string[], description?: string): Schema => ({
		type: 'string',
		enum: [...values],
		description,
	}),
	/** `required` lists the mandatory properties; the rest are optional. */
	obj: (
		properties: Record<string, Schema>,
		required: string[] = [],
		description?: string,
	): Schema => ({
		type: 'object',
		properties,
		// An empty `required` list is invalid in OpenAPI 3.0.
		...(required.length > 0 && { required }),
		description,
	}),
	/** A shared type of `packages/types`, named in the description instead of repeated. */
	type: (name: string, array = false): Schema =>
		array
			? {
					type: 'array',
					items: { type: 'object', description: name },
					description: `${name}[]`,
				}
			: { type: 'object', description: name },
};

const envelope = (extra?: Schema): Schema => ({
	type: 'object',
	required: ['success'],
	properties: { success: { type: 'boolean', enum: [true] }, ...((extra as object) ?? {}) },
});

const errorEnvelope: Schema = {
	type: 'object',
	required: ['success'],
	properties: {
		success: { type: 'boolean', enum: [false] },
		errorDetails: {
			type: 'string',
			description: 'Machine-readable reason, e.g. `invalidCursor`.',
		},
	},
};

/** `GET /internal/status` is the same in every service (see `status.ts`). */
export const statusDoc: ApiDocs = {
	'GET /internal/status': {
		summary: 'Counters of this replica',
		description:
			'Per-process numbers: open requests, requests in the last minute, event streams, event-loop lag, memory.',
		tag: 'internal',
		access: 'internal',
		raw: {
			type: 'object',
			description: 'ReplicaStatus',
			properties: {
				service: { type: 'string' },
				replica: { type: 'string' },
				uptimeSeconds: { type: 'integer' },
				inFlight: { type: 'integer' },
				requestsLastMinute: { type: 'integer' },
				sseConnections: { type: 'integer' },
				eventLoopLagMs: { type: 'number' },
				memoryMB: { type: 'integer' },
			},
		},
	},
};

const ACCESS_ERRORS: Record<RouteAccess, Record<number, string>> = {
	public: {},
	session: { 401: 'No valid session cookie.' },
	moderator: { 401: 'No valid session cookie.', 403: 'The account is not a moderator or admin.' },
	admin: { 401: 'No valid session cookie.', 403: 'The account is not an admin.' },
	internal: { 401: 'Missing or wrong `x-internal-token`.' },
};

/**
 * Registers `@fastify/swagger` in dynamic mode. It only describes the routes: nothing is added to
 * them, so validation and answers stay what the handlers do. Call before any route is registered.
 * The document is built from `docs`; a route missing there still appears, marked undocumented, and
 * the unit test `openapi.spec.ts` of each service fails on it.
 */
export async function registerOpenApi(
	app: FastifyInstance,
	options: { service: string; title: string; docs: ApiDocs },
) {
	await app.register(swagger, {
		openapi: {
			openapi: '3.0.3',
			info: {
				title: options.title,
				version: '1.0.0',
				description: `Routes of ${options.service} as the gateway exposes them (prefix ${GATEWAY_PREFIX}).`,
			},
			servers: [{ url: GATEWAY_PREFIX }],
			components: {
				securitySchemes: {
					sessionCookie: { type: 'apiKey', in: 'cookie', name: 'accessToken' },
					internalToken: { type: 'apiKey', in: 'header', name: 'x-internal-token' },
				},
			},
		},
		transform: ({ schema, url, route }) => {
			const method = String(Array.isArray(route.method) ? route.method[0] : route.method);
			const docKey = `${method.toUpperCase()} ${route.url.replace(/:(\w+)/g, '{$1}')}`;
			const doc = options.docs[docKey];
			// Health, status and the document itself are plumbing, not API.
			if (route.url === '/health' || route.url === '/openapi.json') {
				return { schema: { ...schema, hide: true }, url };
			}
			if (!doc) {
				return { schema: { ...schema, tags: ['undocumented'], summary: docKey }, url };
			}
			const responses: Record<string, unknown> = {
				200: {
					description: 'Success.',
					content: { 'application/json': { schema: doc.raw ?? envelope(doc.returns) } },
				},
			};
			const errors = {
				400: 'The request was refused; see `errorDetails`.',
				...ACCESS_ERRORS[doc.access],
				...doc.errors,
			};
			for (const [status, description] of Object.entries(errors)) {
				responses[status] = {
					description,
					content: { 'application/json': { schema: errorEnvelope } },
				};
			}
			const querystring = doc.query && {
				type: 'object',
				properties: Object.fromEntries(
					Object.entries(doc.query).map(([name, text]) => [
						name.replace(/\?$/, ''),
						{ type: 'string', description: text },
					]),
				),
				required: Object.keys(doc.query).filter((name) => !name.endsWith('?')),
			};
			return {
				schema: {
					...schema,
					summary: doc.summary,
					description: doc.description,
					tags: [doc.tag],
					querystring,
					body: doc.body,
					response: responses,
					security:
						doc.access === 'public'
							? []
							: [
									doc.access === 'internal'
										? { internalToken: [] }
										: { sessionCookie: [] },
								],
				},
				url,
			};
		},
	});
}

/**
 * With OPENAPI_EXPORT=<file> a service writes its document and exits instead of listening: the
 * export script runs each `src/index.ts` that way, so no database or stack is needed.
 */
export async function exportOpenApiIfAsked(app: FastifyInstance): Promise<boolean> {
	const file = process.env.OPENAPI_EXPORT;
	if (!file) {
		return false;
	}
	await app.ready();
	writeFileSync(file, JSON.stringify(app.swagger(), null, '\t'));
	return true;
}
