import crypto from 'node:crypto';
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { API_URL } from '../support/env';
import { expect, test } from '../support/fixtures';
import { internalHeaders } from '../support/internal';
import { MODEL } from '../support/vectors';
import samples from '../support/chromeVectors.json' with { type: 'json' };

const WEIGHTS = join(
	process.cwd(),
	'services/frontend-service/public/models/scroll-student-v4/onnx/model_quantized.onnx',
);
// A second vector-service in `enforce`, beside the stack's (which runs in shadow for the other
// specs). It shares Qdrant, so the public search on the stack sees what it indexed.
const PORT = 3099;
const ENFORCING = `http://localhost:${PORT}/internal/vectors`;

test.describe('vector integrity in enforce mode', () => {
	test.skip(!existsSync(WEIGHTS), 'needs the student under public/models');
	test.describe.configure({ mode: 'serial' });

	let service: ChildProcess;

	test.beforeAll(async () => {
		test.setTimeout(90_000);
		service = spawn('npx', ['dotenv', '-e', '../../.env', '--', 'tsx', 'src/index.ts'], {
			cwd: join(process.cwd(), 'services/vector-service'),
			env: {
				...process.env,
				/* eslint-disable @typescript-eslint/naming-convention */
				PORT_VECTOR_SERVICE: String(PORT),
				VECTOR_VERIFY: 'enforce',
				/* eslint-enable @typescript-eslint/naming-convention */
			},
			stdio: 'ignore',
			// Its own process group: npx and tsx start children that outlive a kill of the parent alone.
			detached: true,
		});

		await expect
			.poll(
				async () => (await fetch(`http://localhost:${PORT}/health`).catch(() => null))?.ok,
				{
					timeout: 60_000,
				},
			)
			.toBe(true);
	});

	test.afterAll(() => {
		if (service?.pid) {
			process.kill(-service.pid, 'SIGTERM');
		}
	});

	test('an honest vector is indexed, a forged one is not, and a replaced post loses its pointer', async ({
		guestApi,
		userApi,
	}) => {
		test.setTimeout(120_000);
		const [{ text, vector }, other] = samples;
		const author = crypto.randomUUID();
		const postID = crypto.randomUUID();
		let lastWasViolation = false;
		const put = async (vectorToSend: number[]) => {
			const response = await guestApi.put(`${ENFORCING}/${postID}`, {
				headers: internalHeaders,
				data: { modelID: MODEL, vector: vectorToSend, text, authorID: author },
			});
			expect(response.status()).toBe(200);
			const body = await response.json();
			lastWasViolation = body.isViolation as boolean;
			return body.verdict as string;
		};
		const found = async () => {
			const response = await userApi.post(`${API_URL}/vectors/search`, {
				data: { modelID: MODEL, vector, limit: 50 },
			});
			return ((await response.json()).candidates as { postID: string }[]).some(
				(c) => c.postID === postID,
			);
		};

		try {
			expect(await put(vector)).toBe('verified');
			expect(lastWasViolation).toBe(false);
			expect(await found()).toBe(true);

			// The post is edited and a forged vector comes with the new text.
			expect(await put(other.vector)).toBe('rejected');
			// Enforcing, so post-service would record a violation for it.
			expect(lastWasViolation).toBe(true);
			expect(await found()).toBe(false);
		} finally {
			await guestApi.delete(`${ENFORCING}/${postID}`, { headers: internalHeaders });
		}
	});
});
