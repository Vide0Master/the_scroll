import type { APIRequestContext, PlaywrightWorkerArgs } from '@playwright/test';
import { createAccount, deleteAccount, type TestAccount } from './accounts';
import { setRoles, signIn } from './session';

export interface Person {
	account: TestAccount;
	api: APIRequestContext;
}

/** A throwaway signed-in account (own roles, own limits); remove it with `leave`. */
export async function person(
	playwright: PlaywrightWorkerArgs['playwright'],
	roles: Parameters<typeof setRoles>[1] = [],
): Promise<Person> {
	const account = await createAccount();
	await setRoles(account, roles);
	return { account, api: await signIn(playwright, account) };
}

export async function leave(...people: Person[]): Promise<void> {
	for (const { account, api } of people) {
		await api.dispose();
		await deleteAccount(account);
	}
}
