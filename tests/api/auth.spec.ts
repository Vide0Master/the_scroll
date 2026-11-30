import { randomUUID } from 'node:crypto';
import { prisma as userDb } from '../../services/user-service/src/lib/prisma';
import { API_URL, forwardedFor } from '../support/env';
import { expect, test } from '../support/fixtures';
import { signIn } from '../support/session';

test.describe('login', () => {
	test('rejects a request without credentials', async ({ guestApi }) => {
		const response = await guestApi.post(`${API_URL}/auth/login`, { data: {} });

		expect(response.status()).toBe(400);
		expect((await response.json()).errorDetails.code).toBe('malformed');
	});

	test('rejects a wrong password and an unknown user with the same answer', async ({
		guestApi,
		account,
	}) => {
		const wrongPassword = await guestApi.post(`${API_URL}/auth/login`, {
			data: { loginName: account.userName, password: 'not-the-password' },
		});
		const unknownUser = await guestApi.post(`${API_URL}/auth/login`, {
			data: {
				loginName: `e2e_no_such_${randomUUID().slice(0, 8)}`,
				password: 'not-the-password',
			},
		});

		expect(wrongPassword.status()).toBe(401);
		expect(unknownUser.status()).toBe(401);
		// Identical bodies: the API must not reveal which usernames exist.
		expect(await wrongPassword.json()).toEqual(await unknownUser.json());
	});

	test('logs in by username and sets an HttpOnly, SameSite=Strict session cookie', async ({
		guestApi,
		account,
	}) => {
		const response = await guestApi.post(`${API_URL}/auth/login`, {
			data: { loginName: account.userName, password: account.password },
		});

		expect(response.status()).toBe(200);

		const cookie = (await guestApi.storageState()).cookies.find(
			(entry) => entry.name === 'accessToken',
		);
		expect(cookie).toMatchObject({ httpOnly: true, sameSite: 'Strict' });
	});

	test('logs in by email as well', async ({ guestApi, account }) => {
		const response = await guestApi.post(`${API_URL}/auth/login`, {
			data: { loginName: account.email, password: account.password },
		});

		expect(response.status()).toBe(200);
	});
});

test.describe('sign-in attempts are limited', () => {
	const attempt = (
		api: import('@playwright/test').APIRequestContext,
		loginName: string,
		password: string,
	) => api.post(`${API_URL}/auth/login`, { data: { loginName, password } });

	test('one login name stops answering after ten failures, whoever asks', async ({
		guestApi,
	}) => {
		const name = `e2e_nobody_${randomUUID().slice(0, 8)}`;

		for (let i = 0; i < 10; i++) {
			expect((await attempt(guestApi, name, 'wrong-password')).status()).toBe(401);
		}

		const blocked = await attempt(guestApi, name, 'wrong-password');
		expect(blocked.status()).toBe(429);
		const body = await blocked.json();
		expect(body.errorDetails.code).toBe('tooManyAttempts');
		expect(body.retryAfter).toBeGreaterThan(0);
	});

	test('a correct password clears the count, so only failures add up', async ({
		guestApi,
		account,
	}) => {
		for (let i = 0; i < 9; i++) {
			await attempt(guestApi, account.userName, 'wrong-password');
		}

		expect((await attempt(guestApi, account.userName, account.password)).status()).toBe(200);

		for (let i = 0; i < 9; i++) {
			expect((await attempt(guestApi, account.userName, 'wrong-password')).status()).toBe(
				401,
			);
		}
	});
});

test.describe('logout', () => {
	test('ends the session on the server and clears the cookie', async ({
		playwright,
		account,
	}) => {
		const api = await signIn(playwright, account);

		try {
			expect((await api.get(`${API_URL}/users/me`)).status()).toBe(200);

			const response = await api.post(`${API_URL}/auth/logout`);
			expect(response.status()).toBe(200);

			expect((await api.get(`${API_URL}/users/me`)).status()).toBe(401);
		} finally {
			await api.dispose();
		}
	});

	test('the old token stops working even when it is sent again', async ({
		playwright,
		account,
	}) => {
		const first = await signIn(playwright, account);
		const token = (await first.storageState()).cookies.find(
			(entry) => entry.name === 'accessToken',
		)!.value;

		try {
			await first.post(`${API_URL}/auth/logout`);

			const replay = await playwright.request.newContext({
				// eslint-disable-next-line @typescript-eslint/naming-convention
				extraHTTPHeaders: { Cookie: `accessToken=${token}`, ...forwardedFor() },
			});
			expect((await replay.get(`${API_URL}/users/me`)).status()).toBe(401);
			await replay.dispose();
		} finally {
			await first.dispose();
		}
	});

	test('is fine without a session and does not touch other sessions', async ({
		playwright,
		guestApi,
		account,
	}) => {
		expect((await guestApi.post(`${API_URL}/auth/logout`)).status()).toBe(200);

		const other = await signIn(playwright, account);
		const mine = await signIn(playwright, account);

		try {
			await mine.post(`${API_URL}/auth/logout`);
			expect((await other.get(`${API_URL}/users/me`)).status()).toBe(200);
		} finally {
			await other.dispose();
			await mine.dispose();
		}
	});
});

test.describe('current user', () => {
	test('requires a session', async ({ guestApi }) => {
		const response = await guestApi.get(`${API_URL}/users/me`);

		expect(response.status()).toBe(401);
	});

	test('returns the session user and never the password hash', async ({ userApi, account }) => {
		const response = await userApi.get(`${API_URL}/users/me`);
		const body = await response.json();

		expect(response.status()).toBe(200);
		expect(body.userData).toMatchObject({
			userID: account.userID,
			userName: account.userName,
		});
		expect(JSON.stringify(body)).not.toContain('password');
		expect(JSON.stringify(body)).not.toContain(account.email);
	});
});

test.describe('registration validation', () => {
	// Valid registrations send an email, so only rejected ones are exercised here.
	const valid = {
		email: 'e2e_new@example.test',
		username: 'e2e_new_user',
		password: 'longenough1',
	};

	for (const [name, patch] of [
		['a malformed email', { email: 'not-an-email' }],
		['a username shorter than 3 characters', { username: 'ab' }],
		['a password shorter than 8 characters', { password: 'short' }],
	] as const) {
		test(`rejects ${name}`, async ({ guestApi }) => {
			const response = await guestApi.post(`${API_URL}/auth/register`, {
				data: { ...valid, ...patch },
			});

			expect(response.status()).toBe(400);
			expect((await response.json()).errorDetails.code).toBe('partialRequest');
		});
	}

	test('rejects a taken username and a taken email with 409', async ({ guestApi, account }) => {
		const takenName = await guestApi.post(`${API_URL}/auth/register`, {
			data: { ...valid, username: account.userName },
		});
		const takenEmail = await guestApi.post(`${API_URL}/auth/register`, {
			data: { ...valid, email: account.email },
		});

		expect(takenName.status()).toBe(409);
		expect((await takenName.json()).errorDetails.code).toBe('usernameTaken');
		expect(takenEmail.status()).toBe(409);
		expect((await takenEmail.json()).errorDetails.code).toBe('emailTaken');
	});

	test('rejects a verification token that is not valid', async ({ guestApi }) => {
		const tooShort = await guestApi.post(`${API_URL}/auth/verify`, { data: { token: 'x' } });
		const unknown = await guestApi.post(`${API_URL}/auth/verify`, {
			data: { token: 'a'.repeat(43) },
		});

		expect(tooShort.status()).toBe(400);
		expect(unknown.ok()).toBe(false);
	});
});

test.describe('availability check', () => {
	test('needs a username or an email', async ({ guestApi }) => {
		const response = await guestApi.post(`${API_URL}/auth/check`, { data: {} });

		expect(response.status()).toBe(400);
	});

	test('reports taken and free names', async ({ guestApi, account }) => {
		const taken = await guestApi.post(`${API_URL}/auth/check`, {
			data: { username: account.userName, email: account.email },
		});
		const free = await guestApi.post(`${API_URL}/auth/check`, {
			data: { username: 'e2e_surely_free', email: 'e2e_surely_free@example.test' },
		});

		expect(await taken.json()).toEqual({
			usernameAvailable: false,
			emailAvailable: false,
			emailBlocked: false,
		});
		expect(await free.json()).toEqual({
			usernameAvailable: true,
			emailAvailable: true,
			emailBlocked: false,
		});
	});
});

test.describe('registration availability', () => {
	const check = (api: import('@playwright/test').APIRequestContext, data: object) =>
		api.post(`${API_URL}/auth/check`, { data }).then((response) => response.json());

	test('a pending registration holds its name and email, unless its mail failed', async ({
		guestApi,
	}) => {
		const id = randomUUID().slice(0, 8);
		const base = {
			passwordHash: '',
			expiresAt: new Date(Date.now() + 60_000),
		};
		const held = { email: `e2e_h_${id}@example.test`, userName: `e2e_h_${id}` };
		const failed = { email: `e2e_f_${id}@example.test`, userName: `e2e_f_${id}` };

		await userDb.pendingRegistration.createMany({
			data: [
				{ ...base, ...held, tokenHash: randomUUID(), mailStatus: 'SENT' },
				{ ...base, ...failed, tokenHash: randomUUID(), mailStatus: 'FAILED' },
			],
		});

		try {
			expect(
				await check(guestApi, { email: held.email, username: held.userName }),
			).toMatchObject({
				emailAvailable: false,
				usernameAvailable: false,
			});
			expect(
				await check(guestApi, { email: failed.email, username: failed.userName }),
			).toMatchObject({ emailAvailable: true, usernameAvailable: true });
		} finally {
			await userDb.pendingRegistration.deleteMany({
				where: { email: { in: [held.email, failed.email] } },
			});
		}
	});
});

test.describe('reserved usernames', () => {
	test('the platform name is never available, nor its look-alikes', async ({ guestApi }) => {
		for (const username of ['thescroll', 'TheScroll', 'the_scroll']) {
			const response = await guestApi.post(`${API_URL}/auth/check`, { data: { username } });
			expect((await response.json()).usernameAvailable, username).toBe(false);
		}
	});
});
