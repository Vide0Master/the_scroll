import 'dotenv/config';
import process from 'node:process';

/**
 * Periodic housekeeping that must run once, not once per replica: it calls the services' internal
 * routes (the worker owns no database). Run exactly one instance.
 */
const token = process.env.INTERNAL_API_TOKEN ?? '';
const userUrl =
	process.env.INTERNAL_USER_SERVICE_URL ?? `http://127.0.0.1:${process.env.PORT_USERS_SERVICE}`;
const mediaUrl =
	process.env.INTERNAL_MEDIA_SERVICE_URL ?? `http://127.0.0.1:${process.env.PORT_MEDIA_SERVICE}`;
// Unset (dev): media-service sweeps for itself. In production it is switched off there and set here.
const sweepMode = process.env.JOBS_MEDIA_SWEEP;
const graceMs = Number(process.env.MEDIA_ORPHAN_GRACE_HOURS ?? 24) * 3_600_000;

if (!token) {
	throw new Error('INTERNAL_API_TOKEN is undefined');
}

async function call(url: string, body: unknown): Promise<unknown> {
	const response = await fetch(url, {
		method: 'POST',
		// eslint-disable-next-line @typescript-eslint/naming-convention
		headers: { 'content-type': 'application/json', 'x-internal-token': token },
		body: JSON.stringify(body),
		signal: AbortSignal.timeout(120_000),
	});

	if (!response.ok) {
		throw new Error(`${url} answered ${response.status}`);
	}

	return response.json();
}

function every(name: string, ms: number, job: () => Promise<unknown>) {
	const run = async () => {
		try {
			console.log(`[jobs] ${name}`, JSON.stringify(await job()));
		} catch (error) {
			console.error(`[jobs] ${name} failed`, error);
		}
	};

	void run();
	setInterval(run, ms).unref();
}

every('purge expired accounts data', 10 * 60_000, () => call(`${userUrl}/internal/purge`, {}));

if (sweepMode === 'dry-run' || sweepMode === 'delete') {
	every('media orphan sweep', 3_600_000, () =>
		call(`${mediaUrl}/internal/media/sweep`, { dryRun: sweepMode === 'dry-run', graceMs }),
	);
}

// Timers are unref'd so they never keep a stopping process alive; this keeps the loop running.
setInterval(() => undefined, 1 << 30);
console.log(`[jobs] started, media sweep: ${sweepMode ?? 'left to media-service'}`);
