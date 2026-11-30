/* eslint-disable @typescript-eslint/naming-convention -- HTTP header names */
// Pieces shared by `load.ts` and `k6.ts`: sign-in, container sampling, fake client addresses.
import { execFileSync } from 'node:child_process';
import type { TestAccount } from '../support/accounts';
import { API_URL } from '../support/env';

export const fakeIP = (n: number) => `10.${(n >> 16) & 255}.${(n >> 8) & 255}.${n & 255}`;
export const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function login(account: TestAccount): Promise<string> {
	const response = await fetch(`${API_URL}/auth/login`, {
		method: 'POST',
		headers: { 'content-type': 'application/json', 'x-forwarded-for': '10.250.0.1' },
		body: JSON.stringify({ loginName: account.userName, password: account.password }),
	});

	if (!response.ok) {
		throw new Error(`login failed: ${response.status}`);
	}

	return response.headers
		.getSetCookie()
		.map((cookie) => cookie.split(';')[0])
		.join('; ');
}

/** `name`: `used / limit` of one container, in MiB, from `docker stats`. */
export function sampleContainers(): Map<string, number> {
	const memory = new Map<string, number>();

	try {
		const out = execFileSync(
			'docker',
			['stats', '--no-stream', '--format', '{{.Name}} {{.MemUsage}}'],
			{ encoding: 'utf8', timeout: 30_000 },
		);

		for (const line of out.split('\n')) {
			const match = line.match(/^(scroll-prod-\S+) ([\d.]+)(MiB|GiB)/);

			if (match) {
				memory.set(match[1], Number(match[2]) * (match[3] === 'GiB' ? 1024 : 1));
			}
		}
	} catch {
		/* no docker here: the stage report simply has no memory column */
	}

	return memory;
}

export function restartCounts(): Map<string, number> {
	const counts = new Map<string, number>();

	try {
		const names = execFileSync(
			'docker',
			['ps', '-a', '--filter', 'name=scroll-prod', '--format', '{{.Names}}'],
			{
				encoding: 'utf8',
			},
		)
			.split('\n')
			.filter(Boolean);

		for (const name of names) {
			const info = execFileSync(
				'docker',
				[
					'inspect',
					'--format',
					'{{.RestartCount}} {{.State.Running}} {{.State.OOMKilled}}',
					name,
				],
				{ encoding: 'utf8' },
			).trim();
			const [restarts, running, oom] = info.split(' ');
			counts.set(
				name,
				Number(restarts) + (running === 'false' ? 1000 : 0) + (oom === 'true' ? 1000 : 0),
			);
		}
	} catch {
		/* see above */
	}

	return counts;
}
