/**
 * Writes `docs/openapi.json`: one OpenAPI document for the whole gateway, merged from the five
 * services' own documents. Each service is started with OPENAPI_EXPORT set, writes its route table
 * and exits, so no database or stack is needed.
 *
 *     npm run openapi
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../..');
const TMP = path.join(ROOT, 'tests/.results/openapi');
const SERVICES = [
	'user-service',
	'post-service',
	'media-service',
	'vector-service',
	'realtime-service',
];

type Operation = Record<string, unknown> & { tags?: string[] };
type Document = {
	paths: Record<string, Record<string, Operation>>;
	components?: { securitySchemes?: Record<string, unknown> };
};

mkdirSync(TMP, { recursive: true });
const paths: Document['paths'] = {};
const owner: Record<string, string> = {};
let securitySchemes: Record<string, unknown> = {};

for (const service of SERVICES) {
	const file = path.join(TMP, `${service}.json`);
	const run = spawnSync('npx', ['tsx', 'src/index.ts'], {
		cwd: path.join(ROOT, 'services', service),
		// eslint-disable-next-line @typescript-eslint/naming-convention
		env: { ...process.env, OPENAPI_EXPORT: file },
		encoding: 'utf8',
		timeout: 90_000,
	});
	if (run.status !== 0) {
		throw new Error(`${service} did not export: ${run.stderr}`);
	}
	const document = JSON.parse(readFileSync(file, 'utf8')) as Document;
	securitySchemes = { ...securitySchemes, ...document.components?.securitySchemes };

	for (const [url, methods] of Object.entries(document.paths)) {
		// Internal routes are not behind the gateway; the same path can exist in several services.
		const isInternal = url.startsWith('/internal/');
		const key = isInternal ? `/internal/${service}${url.slice('/internal'.length)}` : url;

		for (const [method, operation] of Object.entries(methods)) {
			paths[key] ??= {};
			if (paths[key][method]) {
				throw new Error(
					`${method.toUpperCase()} ${key} is served by ${owner[`${method} ${key}`]} and ${service}`,
				);
			}
			owner[`${method} ${key}`] = service;
			paths[key][method] = {
				...operation,
				description: isInternal
					? `Service-to-service (${service}), not reachable through the gateway. ${operation.description ?? ''}`.trim()
					: operation.description,
			};
		}
	}
}

const merged = {
	openapi: '3.0.3',
	info: {
		title: 'The Scroll API',
		version: '1.0.0',
		description:
			'HTTP interface of The Scroll as the nginx gateway exposes it under /api. The server validates, stores, indexes and serves; vectors, tags and profiles it receives are produced on the client device and never trusted.',
	},
	servers: [{ url: '/api' }],
	paths: Object.fromEntries(Object.entries(paths).sort(([a], [b]) => a.localeCompare(b))),
	components: { securitySchemes },
};

mkdirSync(path.join(ROOT, 'docs'), { recursive: true });
writeFileSync(path.join(ROOT, 'docs/openapi.json'), `${JSON.stringify(merged, null, '\t')}\n`);
console.log(
	`docs/openapi.json: ${Object.values(paths).reduce((n, m) => n + Object.keys(m).length, 0)} operations`,
);
