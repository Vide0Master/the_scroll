/* eslint-disable @typescript-eslint/naming-convention -- keys are routes ("GET /posts/{id}"), status codes and media types */
import { s, statusDoc, type ApiDocs } from '@the-scroll/backend-core';

const vector = {
	modelID: s.str('Id of the model that computed the vector.'),
	vector: s.arr(s.num(), 'Unit length, 2 to 4096 finite numbers.'),
};

/** What vector-service answers, keyed `METHOD /path`. */
export const apiDocs: ApiDocs = {
	'POST /vectors/search': {
		summary: 'Posts nearest to a vector',
		description:
			'Pointers only: post id and cosine score. The server measures distance and nothing else; what the vector means, and the final order, are the client’s. Collections are per model, so models never mix.',
		tag: 'vectors',
		access: 'session',
		body: s.obj({ ...vector, limit: s.int('1 to 50, default 20.') }, ['modelID', 'vector']),
		returns: {
			candidates: s.arr(s.obj({ postID: s.uuid(), score: s.num() }, ['postID', 'score'])),
		},
		errors: { 429: 'More than 60 searches a minute for the account.' },
	},
	'POST /internal/vectors/check': {
		summary: 'Check a vector’s shape without storing it',
		description: 'Known model, right dimension, unit length.',
		tag: 'internal',
		access: 'internal',
		body: s.obj(vector, ['modelID', 'vector']),
	},
	'PUT /internal/vectors/{postID}': {
		summary: 'Index a post’s vector',
		description:
			'With `text` and `authorID` the integrity check recomputes the vector from the text and compares (cosine at least 0.9999); the recomputed vector is never stored. The answer says whether the vector entered the index and whether it was a violation.',
		tag: 'internal',
		access: 'internal',
		body: s.obj({ ...vector, text: s.str('Up to 10000 characters.'), authorID: s.str() }, [
			'modelID',
			'vector',
		]),
		returns: {
			verdict: s.oneOf(['verified', 'rejected', 'unaudited', 'unverifiable', 'error', 'off']),
			isViolation: s.bool(),
		},
	},
	'DELETE /internal/vectors/{postID}': {
		summary: 'Remove a post’s vector from every model collection',
		tag: 'internal',
		access: 'internal',
	},
	'POST /internal/vectors/{postID}/audit': {
		summary: 'Recompute a stored vector from the post text',
		description: 'Used by a moderator’s audit; answers match, mismatch or unverifiable.',
		tag: 'internal',
		access: 'internal',
		body: s.obj({ text: s.str(), authorID: s.str() }, ['text']),
		returns: { result: s.oneOf(['match', 'mismatch', 'unverifiable']), cosine: s.num() },
	},
	'GET /internal/vectors/metrics': {
		summary: 'Verdict counters since the counters began',
		tag: 'internal',
		access: 'internal',
		returns: { verdicts: s.obj({}, [], 'Verdict name to count.') },
	},
	...statusDoc,
};
