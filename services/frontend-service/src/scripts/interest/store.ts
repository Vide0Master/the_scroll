import { isInterestProfile, type InterestProfile } from './profile';

const DB_NAME = 'scroll-interest';
const STORE = 'profiles';

// Where IndexedDB is missing or refuses (private mode, Node), the profile lives for the session.
const fallback = new Map<string, InterestProfile>();

function open(): Promise<IDBDatabase> {
	return new Promise((resolve, reject) => {
		const request = indexedDB.open(DB_NAME, 1);
		request.onupgradeneeded = () => request.result.createObjectStore(STORE);
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
	});
}

async function run<T>(mode: IDBTransactionMode, send: (store: IDBObjectStore) => IDBRequest<T>) {
	const db = await open();

	try {
		return await new Promise<T>((resolve, reject) => {
			const request = send(db.transaction(STORE, mode).objectStore(STORE));
			request.onsuccess = () => resolve(request.result);
			request.onerror = () => reject(request.error);
		});
	} finally {
		db.close();
	}
}

/** One profile per account, so two people on one browser never share a taste. */
export async function loadProfile(userID: string): Promise<InterestProfile | null> {
	try {
		const stored = await run('readonly', (store) => store.get(userID));
		return isInterestProfile(stored) ? stored : (fallback.get(userID) ?? null);
	} catch {
		return fallback.get(userID) ?? null;
	}
}

export async function saveProfile(userID: string, profile: InterestProfile) {
	fallback.set(userID, profile);

	try {
		await run('readwrite', (store) => store.put(profile, userID));
	} catch {
		/* kept for this session only */
	}
}

export async function clearProfile(userID: string) {
	fallback.delete(userID);

	try {
		await run('readwrite', (store) => store.delete(userID));
	} catch {
		/* nothing stored */
	}
}
