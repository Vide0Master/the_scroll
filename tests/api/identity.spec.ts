import { createHash, randomUUID } from 'node:crypto';
import { prisma as userDb } from '../../services/user-service/src/lib/prisma';
import { API_URL } from '../support/env';
import { expect, test } from '../support/fixtures';
import { signIn } from '../support/session';

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
const DAY_MS = 24 * 60 * 60 * 1000;

/** A link as the server would have mailed it: only the hash of the token is stored. */
async function seedEmailChange(userID: string, newEmail: string, expiresInMs = 60_000) {
	const token = randomUUID() + randomUUID();
	await userDb.emailChange.create({
		data: {
			userID,
			newEmail,
			tokenHash: sha256(token),
			expiresAt: new Date(Date.now() + expiresInMs),
		},
	});
	return token;
}

test.describe('change username', () => {
	test('works with the password, then waits a month', async ({ playwright, otherAccount }) => {
		const api = await signIn(playwright, otherAccount);
		const newName = `e2e_${randomUUID().slice(0, 8)}`;

		try {
			const wrong = await api.put(`${API_URL}/users/me/username`, {
				data: { userName: newName, password: 'not-it' },
			});
			expect(wrong.status()).toBe(403);

			const changed = await api.put(`${API_URL}/users/me/username`, {
				data: { userName: newName, password: otherAccount.password },
			});
			expect(changed.status()).toBe(200);
			expect((await (await api.get(`${API_URL}/users/me`)).json()).userData.userName).toBe(
				newName,
			);

			const again = await api.put(`${API_URL}/users/me/username`, {
				data: {
					userName: `e2e_${randomUUID().slice(0, 8)}`,
					password: otherAccount.password,
				},
			});
			expect(again.status()).toBe(429);
			const body = await again.json();
			expect(body.errorDetails.code).toBe('tooSoon');
			expect(body.retryAfter).toBeGreaterThan(29 * 24 * 3600);

			await userDb.user.update({
				where: { userID: otherAccount.userID },
				data: { userNameChangedAt: new Date(Date.now() - 31 * DAY_MS) },
			});
			const later = await api.put(`${API_URL}/users/me/username`, {
				data: { userName: otherAccount.userName, password: otherAccount.password },
			});
			expect(later.status()).toBe(200);
		} finally {
			await api.dispose();
		}
	});

	test('refuses a taken name, the same name and a short one', async ({
		playwright,
		account,
		otherAccount,
	}) => {
		const api = await signIn(playwright, otherAccount);

		try {
			const send = (userName: string) =>
				api.put(`${API_URL}/users/me/username`, {
					data: { userName, password: otherAccount.password },
				});

			expect((await send(account.userName)).status()).toBe(409);
			expect((await send(otherAccount.userName)).status()).toBe(400);
			expect((await send('ab')).status()).toBe(400);
			expect(
				(await userDb.user.findUnique({ where: { userID: otherAccount.userID } }))
					?.userNameChangedAt,
			).toBeNull();
		} finally {
			await api.dispose();
		}
	});

	test('refuses the platform name and its look-alikes', async ({ playwright, otherAccount }) => {
		const api = await signIn(playwright, otherAccount);

		try {
			for (const userName of ['thescroll', 'TheScroll', 'the_scroll']) {
				const response = await api.put(`${API_URL}/users/me/username`, {
					data: { userName, password: otherAccount.password },
				});
				expect(response.status(), userName).toBe(409);
			}
		} finally {
			await api.dispose();
		}
	});

	test('needs a session', async ({ guestApi }) => {
		const response = await guestApi.put(`${API_URL}/users/me/username`, {
			data: { userName: 'someone_new', password: 'x' },
		});
		expect(response.status()).toBe(401);
	});

	test('an old mention keeps pointing at the renamed account', async ({
		playwright,
		account,
		otherAccount,
		userApi,
	}) => {
		const target = await signIn(playwright, otherAccount);
		const post = (
			await (
				await userApi.post(`${API_URL}/posts`, {
					data: { content: `e2e hello @${otherAccount.userName}` },
				})
			).json()
		).post;
		const newName = `e2e_${randomUUID().slice(0, 8)}`;

		try {
			const before = await (await userApi.get(`${API_URL}/posts/${post.postID}`)).json();
			expect(before.post.mentions).toEqual([otherAccount.userName]);
			expect(before.post.mentionRenames).toEqual({});

			await target.put(`${API_URL}/users/me/username`, {
				data: { userName: newName, password: otherAccount.password },
			});

			const after = await (await userApi.get(`${API_URL}/posts/${post.postID}`)).json();
			expect(after.post.content).toContain(`@${otherAccount.userName}`);
			expect(after.post.mentions).toEqual([otherAccount.userName]);
			expect(after.post.mentionRenames).toEqual({ [otherAccount.userName]: newName });
			void account;
		} finally {
			await target.dispose();
		}
	});
});

test.describe('change email', () => {
	test('mails the new address and keeps the old one until the link is opened', async ({
		playwright,
		otherAccount,
	}) => {
		const api = await signIn(playwright, otherAccount);
		const newEmail = `e2e_new_${randomUUID().slice(0, 8)}@example.test`;

		try {
			expect(
				(
					await api.post(`${API_URL}/users/me/email`, {
						data: { email: newEmail, password: 'not-it' },
					})
				).status(),
			).toBe(403);

			const sent = await api.post(`${API_URL}/users/me/email`, {
				data: { email: newEmail, password: otherAccount.password },
			});
			expect(sent.status()).toBe(200);

			const user = await userDb.user.findUnique({ where: { userID: otherAccount.userID } });
			expect(user?.email).toBe(otherAccount.email);
			expect(
				(await userDb.emailChange.findUnique({ where: { userID: otherAccount.userID } }))
					?.newEmail,
			).toBe(newEmail);
		} finally {
			await api.dispose();
		}
	});

	test('the link applies it once and starts the month', async ({
		playwright,
		guestApi,
		otherAccount,
	}) => {
		const api = await signIn(playwright, otherAccount);
		const newEmail = `e2e_new_${randomUUID().slice(0, 8)}@example.test`;
		const token = await seedEmailChange(otherAccount.userID, newEmail);

		try {
			const confirm = () =>
				guestApi.post(`${API_URL}/auth/email/confirm`, { data: { token } });

			expect((await confirm()).status()).toBe(200);
			expect((await confirm()).status()).toBe(410);

			const user = await userDb.user.findUnique({ where: { userID: otherAccount.userID } });
			expect(user?.email).toBe(newEmail);
			expect(user?.emailChangedAt).not.toBeNull();

			const again = await api.post(`${API_URL}/users/me/email`, {
				data: {
					email: `e2e_new_${randomUUID().slice(0, 8)}@example.test`,
					password: otherAccount.password,
				},
			});
			expect(again.status()).toBe(429);
			expect((await again.json()).errorDetails.code).toBe('tooSoon');
		} finally {
			await api.dispose();
		}
	});

	test('refuses a taken address, the same address and an expired or unknown link', async ({
		playwright,
		guestApi,
		account,
		otherAccount,
	}) => {
		const api = await signIn(playwright, otherAccount);

		try {
			const send = (email: string) =>
				api.post(`${API_URL}/users/me/email`, {
					data: { email, password: otherAccount.password },
				});

			expect((await send(account.email)).status()).toBe(409);
			expect((await send(otherAccount.email)).status()).toBe(400);
			expect((await send('not-an-email')).status()).toBe(400);

			const expired = await seedEmailChange(
				otherAccount.userID,
				`e2e_new_${randomUUID().slice(0, 8)}@example.test`,
				-1000,
			);
			expect(
				(
					await guestApi.post(`${API_URL}/auth/email/confirm`, {
						data: { token: expired },
					})
				).status(),
			).toBe(410);
			expect(
				(
					await guestApi.post(`${API_URL}/auth/email/confirm`, {
						data: { token: randomUUID() + randomUUID() },
					})
				).status(),
			).toBe(410);
		} finally {
			await api.dispose();
		}
	});

	test('a link whose address was taken meanwhile changes nothing', async ({
		guestApi,
		account,
		otherAccount,
	}) => {
		const token = await seedEmailChange(otherAccount.userID, account.email);

		expect(
			(await guestApi.post(`${API_URL}/auth/email/confirm`, { data: { token } })).status(),
		).toBe(410);
		expect(
			(await userDb.user.findUnique({ where: { userID: otherAccount.userID } }))?.email,
		).toBe(otherAccount.email);
	});
});
