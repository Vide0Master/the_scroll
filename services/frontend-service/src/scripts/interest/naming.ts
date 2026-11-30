import { embedPost } from '../embedding/client';
import { TOPICS, type TopicID } from './topics';

/** A topic counts for an interest from this cosine up; the student's cosines run low (same topic about 0.3), so it is the join threshold, not e5's. */
export const NAME_COSINE = 0.2;
/** Most topic names shown for one interest. */
export const MAX_NAMES = 2;

export interface TopicVector {
	id: TopicID;
	vector: number[];
}

const cosine = (a: number[], b: number[]) => {
	const dot = a.reduce((sum, x, i) => sum + x * b[i], 0);
	return dot / (Math.hypot(...a) * Math.hypot(...b) || 1);
};

/**
 * The topics an interest is closest to, best first, at most `MAX_NAMES` and only those above
 * `NAME_COSINE`: an interest that is close to none of them stays unnamed rather than get a wrong
 * name.
 */
export function guessTopics(vector: number[], topics: TopicVector[]): TopicID[] {
	return topics
		.map((topic) => ({ id: topic.id, similarity: cosine(vector, topic.vector) }))
		.filter((topic) => topic.similarity >= NAME_COSINE)
		.sort((a, b) => b.similarity - a.similarity)
		.slice(0, MAX_NAMES)
		.map((topic) => topic.id);
}

export interface TopicSet {
	modelID: string;
	topics: TopicVector[];
}

let loading: Promise<TopicSet | null> | null = null;

/**
 * The topics' vectors, made on the device with the same model as posts and kept for the session.
 * shortcut: computed again on every page load (about a second for 30 topics), cache them in IndexedDB if it shows. Null when there is no model.
 */
export function loadTopicVectors(): Promise<TopicSet | null> {
	loading ??= (async () => {
		const topics: TopicVector[] = [];
		let modelID = '';

		for (const topic of TOPICS) {
			const embedding = await embedPost(topic.text);

			if (!embedding) {
				return null;
			}

			modelID = embedding.modelID;
			topics.push({ id: topic.id, vector: embedding.vector });
		}

		return { modelID, topics };
	})().catch(() => null);

	return loading;
}
