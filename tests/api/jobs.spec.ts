import crypto from 'node:crypto';
import { prisma as userDb } from '../../services/user-service/src/lib/prisma';
import { SERVICE_PORTS } from '../support/env';
import { internalHeaders } from '../support/internal';
import { expect, test } from '../support/fixtures';

const purge = `http://localhost:${SERVICE_PORTS.users}/internal/purge`;
const hash = () => crypto.randomBytes(16).toString('hex');

test.describe('jobs worker purge', () => {
	test('needs the internal token', async ({ request }) => {
		expect((await request.post(purge, { data: {} })).status()).toBe(401);
	});

	test('removes expired reset links and keeps live ones', async ({ request, account }) => {
		const day = 86_400_000;
		const expired = await userDb.passwordReset.create({
			data: {
				userID: account.userID,
				tokenHash: hash(),
				expiresAt: new Date(Date.now() - day),
			},
		});
		const live = await userDb.passwordReset.create({
			data: {
				userID: account.userID,
				tokenHash: hash(),
				expiresAt: new Date(Date.now() + day),
			},
		});

		try {
			const response = await request.post(purge, { headers: internalHeaders, data: {} });
			expect(response.status()).toBe(200);

			expect(await userDb.passwordReset.findUnique({ where: { id: expired.id } })).toBeNull();
			expect(
				await userDb.passwordReset.findUnique({ where: { id: live.id } }),
			).not.toBeNull();
		} finally {
			await userDb.passwordReset.deleteMany({ where: { userID: account.userID } });
		}
	});
});
