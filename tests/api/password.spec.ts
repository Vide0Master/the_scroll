import { createHash, randomUUID } from 'node:crypto';
import { prisma as userDb } from '../../services/user-service/src/lib/prisma';
import { API_URL } from '../support/env';
import { expect, test } from '../support/fixtures';
import { signIn } from '../support/session';

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
const login = (
	api: import('@playwright/test').APIRequestContext,
	loginName: string,
	password: string,
) => api.post(`${API_URL}/auth/login`, { data: { loginName, password } });

/** A reset link as the server would have mailed it: only the hash of the token is stored. */
async function seedReset(userID: string, expiresInMs = 60_000) {
	const token = randomUUID() + randomUUID();
	await userDb.passwordReset.create({
		data: { userID, tokenHash: sha256(token), expiresAt: new Date(Date.now() + expiresInMs) },
	});
	return token;
}

test.describe('change password', () => {
	test('needs the current password, then ends the other sessions but not this one', async ({
		playwright,
		guestApi,
		otherAccount,
	}) => {
		const mine = await signIn(playwright, otherAccount);
		const elsewhere = await signIn(playwright, otherAccount);
		const newPassword = `new-${randomUUID()}`;

		try {
			const wrong = await mine.put(`${API_URL}/users/me/password`, {
				data: { currentPassword: 'not-it', newPassword },
			});
			expect(wrong.status()).toBe(403);
			expect((await wrong.json()).errorDetails.code).toBe('wrongPassword');

			const changed = await mine.put(`${API_URL}/users/me/password`, {
				data: { currentPassword: otherAccount.password, newPassword },
			});
			expect(changed.status()).toBe(200);

			expect((await mine.get(`${API_URL}/users/me`)).status()).toBe(200);
			expect((await elsewhere.get(`${API_URL}/users/me`)).status()).toBe(401);
			expect(
				(await login(guestApi, otherAccount.userName, otherAccount.password)).status(),
			).toBe(401);
			expect((await login(guestApi, otherAccount.userName, newPassword)).status()).toBe(200);
		} finally {
			await mine.dispose();
			await elsewhere.dispose();
		}
	});

	test('refuses a short or missing new password and a guest', async ({
		playwright,
		guestApi,
		otherAccount,
	}) => {
		const mine = await signIn(playwright, otherAccount);

		try {
			for (const data of [
				{ currentPassword: otherAccount.password, newPassword: 'short' },
				{ currentPassword: otherAccount.password },
				{ newPassword: 'long-enough-1' },
			]) {
				expect((await mine.put(`${API_URL}/users/me/password`, { data })).status()).toBe(
					400,
				);
			}

			const guest = await guestApi.put(`${API_URL}/users/me/password`, {
				data: { currentPassword: 'x', newPassword: 'long-enough-1' },
			});
			expect(guest.status()).toBe(401);
		} finally {
			await mine.dispose();
		}
	});

	test('stops answering after five wrong current passwords', async ({
		playwright,
		otherAccount,
	}) => {
		const mine = await signIn(playwright, otherAccount);

		try {
			for (let i = 0; i < 5; i++) {
				const response = await mine.put(`${API_URL}/users/me/password`, {
					data: { currentPassword: 'not-it', newPassword: 'long-enough-1' },
				});
				expect(response.status()).toBe(403);
			}

			const blocked = await mine.put(`${API_URL}/users/me/password`, {
				data: { currentPassword: otherAccount.password, newPassword: 'long-enough-1' },
			});
			expect(blocked.status()).toBe(429);
			expect((await blocked.json()).errorDetails.code).toBe('tooManyAttempts');
		} finally {
			await mine.dispose();
		}
	});
});

test.describe('forgot password', () => {
	test('answers the same for a known and an unknown email, and only a known one gets a link', async ({
		guestApi,
		otherAccount,
	}) => {
		const known = await guestApi.post(`${API_URL}/auth/forgot`, {
			data: { email: otherAccount.email },
		});
		const unknown = await guestApi.post(`${API_URL}/auth/forgot`, {
			data: { email: `nobody_${randomUUID().slice(0, 8)}@example.test` },
		});

		expect(known.status()).toBe(200);
		expect(await known.json()).toEqual(await unknown.json());
		expect(await userDb.passwordReset.count({ where: { userID: otherAccount.userID } })).toBe(
			1,
		);
	});

	test('asking again within a minute does not send another link', async ({
		guestApi,
		otherAccount,
	}) => {
		for (let i = 0; i < 3; i++) {
			await guestApi.post(`${API_URL}/auth/forgot`, { data: { email: otherAccount.email } });
		}

		const rows = await userDb.passwordReset.findMany({
			where: { userID: otherAccount.userID },
		});
		expect(rows).toHaveLength(1);
	});

	test('refuses something that is not an email', async ({ guestApi }) => {
		const response = await guestApi.post(`${API_URL}/auth/forgot`, { data: { email: 'nope' } });

		expect(response.status()).toBe(400);
	});
});

test.describe('reset password', () => {
	test('sets the new password once and ends every session', async ({
		playwright,
		guestApi,
		otherAccount,
	}) => {
		const session = await signIn(playwright, otherAccount);
		const token = await seedReset(otherAccount.userID);
		const password = `reset-${randomUUID()}`;

		try {
			const done = await guestApi.post(`${API_URL}/auth/reset`, {
				data: { token, password },
			});
			expect(done.status()).toBe(200);

			expect((await session.get(`${API_URL}/users/me`)).status()).toBe(401);
			expect(
				(await login(guestApi, otherAccount.userName, otherAccount.password)).status(),
			).toBe(401);
			expect((await login(guestApi, otherAccount.userName, password)).status()).toBe(200);

			const again = await guestApi.post(`${API_URL}/auth/reset`, {
				data: { token, password: `again-${randomUUID()}` },
			});
			expect(again.status()).toBe(410);
			expect((await again.json()).errorDetails.code).toBe('invalidToken');
		} finally {
			await session.dispose();
		}
	});

	test('refuses an unknown, an expired and a malformed request', async ({
		guestApi,
		otherAccount,
	}) => {
		const expired = await seedReset(otherAccount.userID, -1000);

		for (const token of [randomUUID() + randomUUID(), expired]) {
			const response = await guestApi.post(`${API_URL}/auth/reset`, {
				data: { token, password: 'long-enough-1' },
			});
			expect(response.status()).toBe(410);
		}

		for (const data of [{ token: 'short', password: 'long-enough-1' }, { token: expired }]) {
			expect((await guestApi.post(`${API_URL}/auth/reset`, { data })).status()).toBe(400);
		}

		expect((await login(guestApi, otherAccount.userName, otherAccount.password)).status()).toBe(
			200,
		);
	});
});
