import { prisma as userDb } from '../../services/user-service/src/lib/prisma';
import { API_URL, SERVICE_PORTS } from '../support/env';
import { internalHeaders } from '../support/internal';
import { signIn } from '../support/session';
import { expect, test } from '../support/fixtures';

test.describe('replica status', () => {
	test('every service reports its own load, and only with the internal token', async ({
		request,
	}) => {
		for (const port of Object.values(SERVICE_PORTS)) {
			const url = `http://localhost:${port}/internal/status`;

			expect((await request.get(url)).status()).toBe(401);

			const response = await request.get(url, { headers: internalHeaders });
			expect(response.status()).toBe(200);
			expect(await response.json()).toMatchObject({
				replica: expect.any(String),
				inFlight: expect.any(Number),
				requestsLastMinute: expect.any(Number),
				sseConnections: expect.any(Number),
				memoryMB: expect.any(Number),
			});
		}
	});

	test('the admin page data lists the replicas, for admins only', async ({
		playwright,
		account,
		userApi,
	}) => {
		expect((await userApi.get(`${API_URL}/users/admin/replicas`)).status()).toBe(403);

		await userDb.user.update({ where: { userID: account.userID }, data: { roles: ['ADMIN'] } });

		try {
			const admin = await signIn(playwright, account);
			const body = await (await admin.get(`${API_URL}/users/admin/replicas`)).json();
			await admin.dispose();

			const names = body.services.map((s: { service: string }) => s.service);
			expect(names).toEqual([
				'user-service',
				'post-service',
				'media-service',
				'vector-service',
				'realtime-service',
			]);

			for (const service of body.services) {
				expect(service.replicas.length).toBeGreaterThan(0);
			}
		} finally {
			await userDb.user.update({ where: { userID: account.userID }, data: { roles: [] } });
		}
	});
});
