import { parentPort, workerData } from 'node:worker_threads';
import { createVerifier } from './verifier';

// The recomputation takes tens of milliseconds of pure CPU; here it blocks only this thread.
const embed = createVerifier(workerData.modelDir as string);

parentPort!.on('message', async ({ id, text }: { id: number; text: string }) => {
	try {
		parentPort!.postMessage({ id, vector: await embed(text) });
	} catch (error) {
		parentPort!.postMessage({ id, error: String(error) });
	}
});
