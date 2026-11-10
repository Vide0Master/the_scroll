import { Worker } from 'node:worker_threads';

/** Checks waiting for the worker beyond this are refused, so a flood cannot grow a queue without bound. */
export const MAX_WAITING = 50;

/**
 * `createVerifier` on a worker thread, one check at a time. A check that finds `MAX_WAITING`
 * ahead of it fails at once; the integrity check then reports `error` (not indexed in enforce),
 * and the post itself is untouched.
 */
export function createWorkerVerifier(modelDir: string, maxWaiting = MAX_WAITING) {
	let worker: Worker | undefined;
	let nextID = 0;
	let waiting = 0;
	const pending = new Map<
		number,
		{ resolve: (v: number[]) => void; reject: (e: Error) => void }
	>();

	const start = () => {
		// Runs the .ts file under tsx in dev (the loader flags are inherited) and the .js build otherwise.
		const extension = import.meta.url.endsWith('.ts') ? 'ts' : 'js';
		const created = new Worker(new URL(`./verifierWorker.${extension}`, import.meta.url), {
			workerData: { modelDir },
		});

		created.on('message', ({ id, vector, error }) => {
			const job = pending.get(id);
			pending.delete(id);
			job?.[error ? 'reject' : 'resolve'](error ? new Error(error) : vector);
		});
		created.on('error', (error: Error) => fail(error));
		created.on('exit', () => fail(new Error('verifier worker stopped')));

		return created;
	};

	const fail = (error: Error) => {
		worker = undefined;
		for (const job of pending.values()) {
			job.reject(error);
		}
		pending.clear();
	};

	let tail: Promise<unknown> = Promise.resolve();

	return function embed(text: string): Promise<number[]> {
		if (waiting >= maxWaiting) {
			return Promise.reject(new Error('verifier is busy'));
		}

		waiting++;
		const run = () =>
			new Promise<number[]>((resolve, reject) => {
				const id = nextID++;
				pending.set(id, { resolve, reject });
				(worker ??= start()).postMessage({ id, text });
			}).finally(() => waiting--);
		const result = tail.then(run, run);
		tail = result.catch(() => undefined);

		return result;
	};
}
