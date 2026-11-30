// Runs one k6 scenario (load | stress | spike | soak) against the production stack in Docker and
// prints P95/P99/RPS from k6 beside the peak memory and CPU of the containers (docker stats).
//   PORT_FRONTEND=3020 npx dotenv -e .env -- tsx tests/load/k6.ts <scenario> [--soak-minutes 10] [--posts 5000]
// Like `load.ts` it writes accounts and posts straight into the database, so use the stack's env.
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { prisma as postDb } from '../../services/post-service/src/lib/prisma';
import { createAccount, deleteAccount, type TestAccount } from '../support/accounts';
import { API_URL } from '../support/env';
import { login, pause, restartCounts } from './common';

const scenario = process.argv[2];
const arg = (name: string, fallback: string) => {
	const at = process.argv.indexOf(`--${name}`);
	return at > -1 ? process.argv[at + 1] : fallback;
};

if (!['load', 'stress', 'spike', 'soak'].includes(scenario)) {
	throw new Error('usage: k6.ts <load|stress|spike|soak>');
}

const WRITERS = 20;
const SEED_POSTS = Number(arg('posts', '5000'));
const outDir = path.resolve(import.meta.dirname, '../../diploma/work/k6');
mkdirSync(outDir, { recursive: true });

/** Peak memory (MiB) and CPU (% of one core) per container, sampled until `isRunning` turns false. */
async function sample(isRunning: () => boolean) {
	const peak = new Map<string, { mem: number; cpu: number }>();

	while (isRunning()) {
		try {
			const out = execFileSync(
				'docker',
				['stats', '--no-stream', '--format', '{{.Name}} {{.CPUPerc}} {{.MemUsage}}'],
				{ encoding: 'utf8', timeout: 60_000 },
			);

			for (const line of out.split('\n')) {
				const m = line.match(/^(scroll-prod-\S+) ([\d.]+)% ([\d.]+)(MiB|GiB)/);

				if (m) {
					const old = peak.get(m[1]) ?? { mem: 0, cpu: 0 };
					peak.set(m[1], {
						mem: Math.max(old.mem, Number(m[3]) * (m[4] === 'GiB' ? 1024 : 1)),
						cpu: Math.max(old.cpu, Number(m[2])),
					});
				}
			}
		} catch {
			/* docker stats is a bonus, the k6 numbers stand without it */
		}

		await pause(2000);
	}

	return peak;
}

const writers: { account: TestAccount; cookie: string }[] = [];

try {
	for (let n = 0; n < WRITERS; n++) {
		const account = await createAccount();
		writers.push({ account, cookie: await login(account) });
	}

	await postDb.post.createMany({
		data: Array.from({ length: SEED_POSTS }, (_, n) => ({
			authorID: writers[n % WRITERS].account.userID,
			content: `load seed ${n} the quick brown fox jumps over the lazy dog #load${n % 50}`,
			createdAt: new Date(Date.now() - n * 60_000),
		})),
	});

	const restartsBefore = restartCounts();
	let isRunning = true;
	const sampler = sample(() => isRunning);
	const summary = `${scenario}.json`;
	const code = await new Promise<number | null>((resolve) => {
		const k6 = spawn(
			'docker',
			[
				'run',
				'--rm',
				'--user',
				`${process.getuid?.()}:${process.getgid?.()}`,
				'--network',
				'host',
				'-v',
				`${import.meta.dirname}:/scripts:ro`,
				'-v',
				`${outDir}:/out`,
				'-e',
				`SCENARIO=${scenario}`,
				'-e',
				`BASE_URL=${API_URL}`,
				'-e',
				`SOAK_MINUTES=${arg('soak-minutes', '10')}`,
				'-e',
				`COOKIES=${JSON.stringify(writers.map((w) => w.cookie))}`,
				'grafana/k6',
				'run',
				'--quiet',
				`--summary-export=/out/${summary}`,
				'/scripts/k6.js',
			],
			{ stdio: 'inherit' },
		);
		k6.on('close', resolve);
	});
	isRunning = false;
	const peak = await sampler;

	console.log(
		`\nk6 exit code ${code} (99 = a threshold was crossed); summary: diploma/work/k6/${summary}`,
	);
	console.log('peak per container (MiB, CPU % of one core):');

	for (const [name, { mem, cpu }] of [...peak].sort()) {
		console.log(`  ${name}: ${Math.round(mem)} MiB, ${Math.round(cpu)} %`);
	}

	const changed = [...restartCounts()].filter(([n, v]) => v !== (restartsBefore.get(n) ?? 0));
	console.log(
		changed.length
			? `restarted or down: ${changed.map(([n]) => n).join(', ')}`
			: 'no container restarted',
	);
} finally {
	await postDb.post.deleteMany({
		where: { authorID: { in: writers.map(({ account }) => account.userID) } },
	});

	for (const { account } of writers) {
		await deleteAccount(account).catch(() => undefined);
	}
}

process.exit(0);
