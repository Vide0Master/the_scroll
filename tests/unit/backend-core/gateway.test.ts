/* eslint-disable @typescript-eslint/naming-convention -- env variable and header names */
import { hostname } from 'node:os';
import { expect, test } from '@playwright/test';
import { createMicroservice } from '../../../packages/backend-core/src/factory';

/** Builds a service with the given env, asks `/ip` as the gateway would and closes it. */
async function ask(env: Record<string, string | undefined>, headers: Record<string, string>) {
	const saved = { ...process.env };
	Object.assign(process.env, env);

	try {
		const { app } = await createMicroservice({
			name: 'test',
			port: 0,
			cookieSecret: 'x',
			setup: (instance) => {
				instance.get('/ip', async (request) => ({ ip: request.ip }));
			},
		});
		const response = await app.inject({
			method: 'GET',
			url: '/ip',
			remoteAddress: '10.0.0.2',
			headers,
		});
		await app.close();
		return response;
	} finally {
		process.env = saved;
	}
}

test.describe('behind the gateway', () => {
	test('without TRUST_PROXY the forwarded address is ignored', async () => {
		const response = await ask(
			{ TRUST_PROXY: undefined },
			{ 'x-forwarded-for': '203.0.113.9' },
		);
		expect(response.json().ip).toBe('10.0.0.2');
	});

	test('with one trusted hop the address the gateway forwarded is the client', async () => {
		const response = await ask({ TRUST_PROXY: '1' }, { 'x-forwarded-for': '203.0.113.9' });
		expect(response.json().ip).toBe('203.0.113.9');
	});

	test('CORS allows the configured origin only, any origin when unset', async () => {
		const own = await ask(
			{ CORS_ORIGINS: 'https://scroll.example' },
			{ origin: 'https://scroll.example' },
		);
		expect(own.headers['access-control-allow-origin']).toBe('https://scroll.example');

		const foreign = await ask(
			{ CORS_ORIGINS: 'https://scroll.example' },
			{ origin: 'https://evil.example' },
		);
		expect(foreign.headers['access-control-allow-origin']).toBeUndefined();

		const open = await ask({ CORS_ORIGINS: undefined }, { origin: 'http://localhost:3020' });
		expect(open.headers['access-control-allow-origin']).toBe('http://localhost:3020');
	});

	test('every answer names the replica that gave it', async () => {
		const response = await ask({}, {});
		expect(response.headers['x-replica']).toBe(hostname());
	});
});
