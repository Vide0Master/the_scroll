import { randomUUID } from 'node:crypto';
import { createEventPublisher, EVENT_STREAMS, redisUrlFromEnv } from '@the-scroll/backend-core';
import { prisma as userDb } from '../../services/user-service/src/lib/prisma';
import { SERVICE_PORTS } from '../support/env';
import { internalHeaders } from '../support/internal';
import { expect, test } from '../support/fixtures';

const result = `http://localhost:${SERVICE_PORTS.users}/internal/mail-result`;

async function pendingRow() {
	const id = randomUUID().slice(0, 8);

	return userDb.pendingRegistration.create({
		data: {
			email: `e2e_m_${id}@example.test`,
			userName: `e2e_m_${id}`,
			passwordHash: '',
			tokenHash: randomUUID(),
			mailStatus: 'PENDING',
			expiresAt: new Date(Date.now() + 60_000),
		},
	});
}

const statusOf = async (id: string) =>
	(await userDb.pendingRegistration.findUnique({ where: { id } }))?.mailStatus;

test.describe('mail worker', () => {
	test('the worker report moves a registration from PENDING to SENT or FAILED', async ({
		request,
	}) => {
		const sent = await pendingRow();
		const failed = await pendingRow();

		try {
			const post = (data: object) => request.post(result, { headers: internalHeaders, data });

			expect((await request.post(result, { data: {} })).status()).toBe(401);
			expect((await post({ kind: 'verification' })).status()).toBe(400);

			await post({ kind: 'verification', refID: sent.id, ok: true });
			await post({ kind: 'verification', refID: failed.id, ok: false, error: 'rejected' });

			expect(await statusOf(sent.id)).toBe('SENT');
			expect(await statusOf(failed.id)).toBe('FAILED');
		} finally {
			await userDb.pendingRegistration.deleteMany({
				where: { id: { in: [sent.id, failed.id] } },
			});
		}
	});

	test('a queued mail is picked up by the worker, which reports back', async () => {
		test.skip(!redisUrlFromEnv(), 'needs Redis');

		const row = await pendingRow();

		try {
			await createEventPublisher(redisUrlFromEnv()).publish(EVENT_STREAMS.mail, {
				kind: 'verification',
				to: row.email,
				url: 'http://localhost:3000/auth/verify?token=test',
				refID: row.id,
			});

			await expect.poll(() => statusOf(row.id), { timeout: 20_000 }).toBe('SENT');
		} finally {
			await userDb.pendingRegistration.deleteMany({ where: { id: row.id } });
		}
	});
});
