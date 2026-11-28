import { config } from '../config/env';

export interface Candidate {
	postID: string;
	score: number;
}

const ready = new Set<string>();

async function call(method: string, path: string, body?: unknown): Promise<unknown> {
	const response = await fetch(`${config.qdrantUrl}${path}`, {
		method,
		// eslint-disable-next-line @typescript-eslint/naming-convention
		headers: { 'Content-Type': 'application/json' },
		body: body === undefined ? undefined : JSON.stringify(body),
	});

	if (!response.ok) {
		throw new Error(`Qdrant ${method} ${path} failed: ${response.status}`);
	}

	return response.json();
}

// One collection per model, so vectors of different models can never be compared.
const collectionOf = (modelID: string) => `posts_${modelID.replace(/[^a-z0-9_]/g, '_')}`;

async function ensureCollection(modelID: string): Promise<string> {
	const name = collectionOf(modelID);

	if (!ready.has(name)) {
		const exists = (await call('GET', `/collections/${name}/exists`)) as {
			result: { exists: boolean };
		};

		if (!exists.result.exists) {
			await call('PUT', `/collections/${name}`, {
				vectors: { size: config.models.get(modelID), distance: 'Cosine' },
			});
		}

		ready.add(name);
	}

	return name;
}

/** Stores (or replaces) the pointer of a post. The point id is the postID, which is a UUID. */
export async function upsertVector(
	modelID: string,
	postID: string,
	vector: number[],
	// `audited`: the server recomputed this vector and it matched; the others were accepted on trust.
	origin: { authorID?: string; audited: boolean },
) {
	const name = await ensureCollection(modelID);
	await call('PUT', `/collections/${name}/points?wait=true`, {
		points: [{ id: postID, vector, payload: { postID, ...origin } }],
	});
}

/**
 * After an author is caught with a forged vector: drop their vectors that were never checked, as
 * they may be forged too. The posts stay; the checked ones stay.
 */
export async function deleteUnauditedOf(authorID: string) {
	for (const modelID of config.models.keys()) {
		const name = await ensureCollection(modelID);
		await call('POST', `/collections/${name}/points/delete?wait=true`, {
			filter: {
				must: [
					{ key: 'authorID', match: { value: authorID } },
					{ key: 'audited', match: { value: false } },
				],
			},
		});
	}
}

/** Removes a post from every model's collection; callers don't know which model embedded it. */
export async function deleteVector(postID: string) {
	for (const modelID of config.models.keys()) {
		const name = await ensureCollection(modelID);
		await call('POST', `/collections/${name}/points/delete?wait=true`, { points: [postID] });
	}
}

export async function searchVectors(
	modelID: string,
	vector: number[],
	limit: number,
): Promise<Candidate[]> {
	const name = await ensureCollection(modelID);
	const found = (await call('POST', `/collections/${name}/points/search`, {
		vector,
		limit,
		// eslint-disable-next-line @typescript-eslint/naming-convention
		with_payload: ['postID'],
	})) as { result: { score: number; payload: { postID: string } }[] };

	return found.result.map((hit) => ({ postID: hit.payload.postID, score: hit.score }));
}

/** The stored vector of a post and the model that made it, or null when it has no pointer. */
export async function fetchVector(
	postID: string,
): Promise<{ modelID: string; vector: number[] } | null> {
	for (const modelID of config.models.keys()) {
		const name = await ensureCollection(modelID);
		const found = (await call('POST', `/collections/${name}/points`, {
			ids: [postID],
			with_vector: true, // eslint-disable-line @typescript-eslint/naming-convention
		})) as { result: { vector: number[] }[] };

		if (found.result[0]?.vector) {
			return { modelID, vector: found.result[0].vector };
		}
	}

	return null;
}
