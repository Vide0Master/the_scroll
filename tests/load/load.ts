/* eslint-disable @typescript-eslint/naming-convention -- HTTP header names */
// Load test of a running stack through the gateway: ramps up simulated users in stages and
// reports, per stage, throughput, answer codes, latency percentiles and container health.
//   PORT_FRONTEND=3020 npx tsx tests/load/load.ts [--stages 25,50,100] [--seconds 20] [--think 1000]
// Writes accounts straight into the database the services use (same as the Playwright fixtures),
// so run it with the same env as the stack. Every simulated user sends its own X-Forwarded-For
// (the gateway trusts it from private networks), otherwise one address would hit the flood limits.
import { execFileSync } from 'node:child_process';
import { prisma as postDb } from '../../services/post-service/src/lib/prisma';
import { createAccount, deleteAccount, type TestAccount } from '../support/accounts';
import { API_URL } from '../support/env';

const arg = (name: string, fallback: string) => {
	const at = process.argv.indexOf(`--${name}`);
	return at > -1 ? process.argv[at + 1] : fallback;
};
const STAGES = arg('stages', '25,50,100,200,400,800').split(',').map(Number);
const SECONDS = Number(arg('seconds', '20'));
/** Mean pause between one user's requests; 0 asks for the most the stack can serve. */
const THINK_MS = Number(arg('think', '1000'));
const WRITERS = 20;
/** Posts written straight into the database first, so feeds and searches have something to page through. */
const SEED_POSTS = Number(arg('posts', '5000'));

interface Result {
	status: number;
	/** Route without ids, for telling which calls fail. */
	route: string;
	ms: number;
}

const routeOf = (init: RequestInit, path: string) =>
	`${init.method ?? 'GET'} ${path.replace(/[0-9a-f-]{36}/g, ':id').replace(/\?.*/, '')}`;
const fakeIP = (n: number) => `10.${(n >> 16) & 255}.${(n >> 8) & 255}.${n & 255}`;
const pick = <T>(items: T[]) => items[Math.floor(Math.random() * items.length)];
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function login(account: TestAccount): Promise<string> {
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
function sampleContainers(): Map<string, number> {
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

function restartCounts(): Map<string, number> {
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

const percentile = (sorted: number[], p: number) =>
	sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] : 0;

async function main() {
	const writers: { account: TestAccount; cookie: string }[] = [];

	for (let n = 0; n < WRITERS; n++) {
		const account = await createAccount();
		writers.push({ account, cookie: await login(account) });
	}

	if (SEED_POSTS > 0) {
		const now = Date.now();
		await postDb.post.createMany({
			data: Array.from({ length: SEED_POSTS }, (_, n) => ({
				authorID: writers[n % WRITERS].account.userID,
				content: `load seed ${n} the quick brown fox jumps over the lazy dog #load${n % 50}`,
				createdAt: new Date(now - n * 60_000),
			})),
		});
	}

	const feed = (await (await fetch(`${API_URL}/posts/feed?limit=50`)).json()) as {
		posts: { postID: string; authorID: string }[];
	};
	const posts = feed.posts;
	const restartsBefore = restartCounts();
	const peakMemory = new Map<string, number>();
	const rows: string[] = [];
	let userCounter = 1;

	try {
		for (const users of STAGES) {
			const results: Result[] = [];
			const stopAt = Date.now() + SECONDS * 1000;
			let isSampling = true;
			const sampler = (async () => {
				while (isSampling) {
					for (const [name, mib] of sampleContainers()) {
						peakMemory.set(name, Math.max(peakMemory.get(name) ?? 0, mib));
					}

					await pause(4000);
				}
			})();

			const user = async (id: number) => {
				const ip = fakeIP(id);
				const writer = id % 5 === 0 ? writers[id % WRITERS] : null;
				const call = async (path: string, init: RequestInit = {}) => {
					const started = performance.now();

					try {
						const response = await fetch(`${API_URL}${path}`, {
							...init,
							headers: {
								'x-forwarded-for': ip,
								'content-type': 'application/json',
								...(writer ? { cookie: writer.cookie } : {}),
							},
							signal: AbortSignal.timeout(15_000),
						});
						await response.arrayBuffer();
						results.push({
							status: response.status,
							route: routeOf(init, path),
							ms: performance.now() - started,
						});
					} catch {
						results.push({
							status: 0,
							route: routeOf(init, path),
							ms: performance.now() - started,
						});
					}
				};

				while (Date.now() < stopAt) {
					const roll = Math.random();
					const post = pick(posts);

					if (writer && roll < 0.1) {
						await call('/posts', {
							method: 'POST',
							body: JSON.stringify({ content: `load test ${id} ${Date.now()}` }),
						});
					} else if (writer && roll < 0.35) {
						await call(`/posts/${post.postID}/like`, { method: 'PUT' });
					} else if (roll < 0.6) {
						await call('/posts/feed?limit=20');
					} else if (roll < 0.75) {
						await call(`/posts/user/${post.authorID}?limit=20`);
					} else if (roll < 0.85) {
						await call('/posts/search?q=the');
					} else if (roll < 0.93) {
						await call('/posts/trending');
					} else {
						await call(`/posts/${post.postID}`);
					}

					if (THINK_MS > 0) {
						await pause(THINK_MS * (0.5 + Math.random()));
					}
				}
			};

			await Promise.all(Array.from({ length: users }, () => user(userCounter++)));
			isSampling = false;
			await sampler;

			const ok = results.filter((r) => r.status >= 200 && r.status < 300).length;
			const limited = results.filter((r) => r.status === 429).length;
			const clientErrors = results.filter(
				(r) => r.status >= 400 && r.status < 500 && r.status !== 429,
			).length;
			const serverErrors = results.filter((r) => r.status >= 500).length;
			const failed = results.filter((r) => r.status === 0).length;
			const sorted = results.map((r) => r.ms).sort((a, b) => a - b);
			rows.push(
				`${String(users).padStart(5)} users | ${String(Math.round(results.length / SECONDS)).padStart(5)} req/s | ok ${ok} 429 ${limited} 4xx ${clientErrors} 5xx ${serverErrors} timeout/err ${failed} | p50 ${Math.round(percentile(sorted, 0.5))} p95 ${Math.round(percentile(sorted, 0.95))} p99 ${Math.round(percentile(sorted, 0.99))} ms`,
			);
			console.log(rows.at(-1));

			const failures = new Map<string, number>();

			for (const result of results.filter((r) => r.status >= 400 || r.status === 0)) {
				const key = `${result.status} ${result.route}`;
				failures.set(key, (failures.get(key) ?? 0) + 1);
			}

			for (const [key, count] of failures) {
				console.log(`        ${count} x ${key}`);
			}

			const bad = (serverErrors + failed) / Math.max(1, results.length);

			if (bad > 0.2) {
				console.log('stopping: more than 20% of the requests failed');
				break;
			}

			await pause(5000);
		}
	} finally {
		const restartsAfter = restartCounts();
		console.log('\npeak memory (MiB) per container:');

		for (const [name, mib] of [...peakMemory].sort()) {
			console.log(`  ${name}: ${Math.round(mib)}`);
		}

		const changed = [...restartsAfter].filter(
			([name, n]) => n !== (restartsBefore.get(name) ?? 0),
		);
		console.log(
			changed.length
				? `\ncontainers restarted or down: ${changed.map(([n]) => n).join(', ')}`
				: '\nno container restarted',
		);

		await postDb.post.deleteMany({
			where: { authorID: { in: writers.map(({ account }) => account.userID) } },
		});

		for (const { account } of writers) {
			await deleteAccount(account).catch(() => undefined);
		}
	}
}

await main();
process.exit(0);
