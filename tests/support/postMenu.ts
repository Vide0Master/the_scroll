import type { Locator } from '@playwright/test';

/** Opens the "more actions" menu of a post card. */
export async function openPostMenu(card: Locator) {
	await card.getByRole('button', { name: 'More actions' }).click();
}

/** Picks an item (report, edit, delete, remove) from the menu of a post card. */
export async function chooseFromPostMenu(card: Locator, item: string) {
	await openPostMenu(card);
	await card.getByRole('menuitem', { name: item }).click();
}
