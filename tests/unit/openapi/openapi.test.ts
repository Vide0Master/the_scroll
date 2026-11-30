import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import type { ApiDocs } from '../../../packages/backend-core/src/openapi';
import { apiDocs as media } from '../../../services/media-service/src/openapi';
import { apiDocs as post } from '../../../services/post-service/src/openapi';
import { apiDocs as realtime } from '../../../services/realtime-service/src/openapi';
import { apiDocs as user } from '../../../services/user-service/src/openapi';
import { apiDocs as vector } from '../../../services/vector-service/src/openapi';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const OUT = path.join(ROOT, 'tests/.results/openapi');

const services: [string, ApiDocs][] = [
	['user-service', user],
	['post-service', post],
	['media-service', media],
	['vector-service', vector],
	['realtime-service', realtime],
];

type Doc = { paths: Record<string, Record<string, { summary?: string; tags?: string[] }>> };

/** Each service writes its document from its real route table and exits; no stack is needed. */
function exportDocument(service: string): Doc {
	mkdirSync(OUT, { recursive: true });
	const file = path.join(OUT, `${service}.json`);
	const run = spawnSync('npx', ['tsx', 'src/index.ts'], {
		cwd: path.join(ROOT, 'services', service),
		// eslint-disable-next-line @typescript-eslint/naming-convention
		env: { ...process.env, OPENAPI_EXPORT: file },
		encoding: 'utf8',
		timeout: 90_000,
	});
	expect(run.status, run.stderr).toBe(0);
	return JSON.parse(readFileSync(file, 'utf8')) as Doc;
}

for (const [service, docs] of services) {
	test(`${service}: every route is documented and every description belongs to a route`, () => {
		const document = exportDocument(service);
		const operations = Object.entries(document.paths).flatMap(([url, methods]) =>
			Object.entries(methods).map(([method, operation]) => ({
				key: `${method.toUpperCase()} ${url}`,
				operation,
			})),
		);
		const undocumented = operations.filter((o) => o.operation.tags?.includes('undocumented'));

		expect(
			undocumented.map((o) => o.key),
			'routes without a description',
		).toEqual([]);
		expect(operations.length).toBeGreaterThan(0);

		const known = new Set(operations.map((o) => o.key));
		expect(
			Object.keys(docs).filter((key) => !known.has(key)),
			'descriptions without a route',
		).toEqual([]);
		for (const { key, operation } of operations) {
			expect(operation.summary, key).toBeTruthy();
		}
	});
}
