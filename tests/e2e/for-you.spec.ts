import { randomUUID } from 'node:crypto';
import type { APIRequestContext, Page } from '@playwright/test';
import { API_URL } from '../support/env';
import { expect, test } from '../support/fixtures';
import { signIn } from '../support/session';
import { MODEL, unit } from '../support/vectors';

const POSTS = `${API_URL}/posts`;

async function publish(api: APIRequestContext, content: string, axis?: number) {
	const data = {
		content,
		...(axis === undefined ? {} : { embedding: { modelID: MODEL, vector: unit(axis) } }),
	};
	return (await (await api.post(POSTS, { data })).json()).post as { postID: string };
}

/** Writes a profile that likes `axis` straight into the browser's IndexedDB, like the app would. */
function seedProfile(page: Page, userID: string, ...axes: number[]) {
	return page.evaluate(
		({ userID, vectors, modelID }) =>
			new Promise<void>((resolve, reject) => {
				const open = indexedDB.open('scroll-interest', 1);
				open.onupgradeneeded = () => open.result.createObjectStore('profiles');
				open.onerror = () => reject(open.error);
				open.onsuccess = () => {
					const tx = open.result.transaction('profiles', 'readwrite');
					tx.objectStore('profiles').put(
						{
							modelID,
							interests: vectors.map((vector) => ({ vector, updatedAt: Date.now() })),
							updatedAt: Date.now(),
						},
						userID,
					);
					tx.oncomplete = () => resolve();
				};
			}),
		{ userID, vectors: axes.map((axis) => unit(axis).map((x) => x * 5)), modelID: MODEL },
	);
}

const orderOf = async (page: Page, texts: string[]) => {
	const shown = await page.locator('article').allInnerTexts();
	return texts
		.map((text) => ({ text, at: shown.findIndex((t) => t.includes(text)) }))
		.sort((a, b) => a.at - b.at)
		.map((entry) => entry.text);
};

test.describe('the personalised feed', () => {
	test('a person who liked a topic sees its older posts above newer unrelated ones', async ({
		userPage,
		account,
		otherAccount,
		playwright,
	}) => {
		const tag = randomUUID().slice(0, 8);
		const [match, other, plain] = [`match ${tag}`, `other ${tag}`, `plain ${tag}`];
		const author = await signIn(playwright, otherAccount);
		const created: { postID: string }[] = [];

		try {
			created.push(await publish(author, match, 300));
			created.push(await publish(author, other, 301));
			created.push(await publish(author, plain));

			await userPage.goto('/');
			await seedProfile(userPage, account.userID, 300);
			await userPage.reload();

			await expect(userPage.locator('article', { hasText: plain })).toBeVisible();
			// Only the best match is certain: the rest depend on other posts that have vectors.
			expect((await orderOf(userPage, [match, other, plain]))[0]).toBe(match);
		} finally {
			for (const { postID } of created) {
				await author.delete(`${POSTS}/${postID}`);
			}
			await author.dispose();
		}
	});

	test('a person with two interests sees posts of both above unrelated ones', async ({
		userPage,
		account,
		otherAccount,
		playwright,
	}) => {
		const tag = randomUUID().slice(0, 8);
		const [cats, cars] = [`cats ${tag}`, `cars ${tag}`];
		const author = await signIn(playwright, otherAccount);
		const created: { postID: string }[] = [];

		try {
			created.push(await publish(author, cats, 300));
			created.push(await publish(author, cars, 310));
			for (let n = 0; n < 12; n++) {
				created.push(await publish(author, `plain ${n} ${tag}`));
			}

			await userPage.goto('/');
			await seedProfile(userPage, account.userID, 300, 310);
			await userPage.reload();

			await expect(userPage.locator('article', { hasText: `plain 11 ${tag}` })).toBeVisible();
			// An average of the two themes would sit between them and find neither.
			const order = await orderOf(userPage, [cats, cars]);
			const shown = await userPage.locator('article').allInnerTexts();
			expect(order).toHaveLength(2);
			for (const text of [cats, cars]) {
				expect(shown.findIndex((t) => t.includes(text))).toBeGreaterThanOrEqual(0);
				expect(shown.findIndex((t) => t.includes(text))).toBeLessThan(6);
			}
		} finally {
			for (const { postID } of created) {
				await author.delete(`${POSTS}/${postID}`);
			}
			await author.dispose();
		}
	});

	test('with no profile the feed is chronological, and "Latest" always is', async ({
		userPage,
		account,
		otherAccount,
		playwright,
	}) => {
		const tag = randomUUID().slice(0, 8);
		const [match, plain] = [`match ${tag}`, `plain ${tag}`];
		const author = await signIn(playwright, otherAccount);
		const created: { postID: string }[] = [];

		try {
			created.push(await publish(author, match, 300));
			created.push(await publish(author, plain));

			await userPage.goto('/');
			await expect(userPage.locator('article', { hasText: plain })).toBeVisible();
			expect(await orderOf(userPage, [match, plain])).toEqual([plain, match]);

			await seedProfile(userPage, account.userID, 300);
			await userPage.reload();
			await userPage.getByRole('tab', { name: 'Latest' }).click();
			await expect(userPage.locator('article', { hasText: plain })).toBeVisible();
			expect(await orderOf(userPage, [match, plain])).toEqual([plain, match]);
		} finally {
			for (const { postID } of created) {
				await author.delete(`${POSTS}/${postID}`);
			}
			await author.dispose();
		}
	});
});
