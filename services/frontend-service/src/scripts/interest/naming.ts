import { embedPost } from '../embedding/client';
import { TOPICS, type TopicID } from './topics';

/** A topic counts for an interest from this cosine up, measured after centring (see `guessTopics`): on 12 sample posts the right topic scored 0.16 to 0.63 and wrong ones stayed under 0.25. */
export const NAME_COSINE = 0.15;
/** A second name must be at least this share of the best one's cosine: close seconds are mostly noise. */
export const SECOND_SHARE = 0.6;
/** Most topic names shown for one interest. */
export const MAX_NAMES = 2;

export interface TopicVector {
	id: TopicID;
	vector: number[];
}

const unit = (v: number[]) => v.map((x) => x / (Math.hypot(...v) || 1));

/** Takes the part every topic shares away, so generic topics stop winning for every text. */
const centre = (vector: number[], mean: number[]) => {
	const u = unit(vector);
	return u.map((x, i) => x - mean[i]);
};

const cosine = (a: number[], b: number[]) => {
	const dot = a.reduce((sum, x, i) => sum + x * b[i], 0);
	return dot / (Math.hypot(...a) * Math.hypot(...b) || 1);
};

/**
 * The topics an interest is closest to, best first, at most `MAX_NAMES` and only those above
 * `NAME_COSINE`: an interest that is close to none of them stays unnamed rather than get a wrong
 * name.
 */
export function guessTopics(vector: number[], topics: TopicVector[], mean?: number[]): TopicID[] {
	const direction = mean ? centre(vector, mean) : vector;

	return topics
		.map((topic) => ({ id: topic.id, similarity: cosine(direction, topic.vector) }))
		.filter((topic) => topic.similarity >= NAME_COSINE)
		.sort((a, b) => b.similarity - a.similarity)
		.filter((topic, n, all) => n === 0 || topic.similarity >= all[0].similarity * SECOND_SHARE)
		.slice(0, MAX_NAMES)
		.map((topic) => topic.id);
}

export interface TopicSet {
	modelID: string;
	/** Centred on `mean`, see `guessTopics`. */
	topics: TopicVector[];
	mean: number[];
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

		const units = topics.map((topic) => unit(topic.vector));
		const mean = units[0].map((_, i) => units.reduce((sum, v) => sum + v[i], 0) / units.length);

		return {
			modelID,
			mean,
			topics: topics.map((topic, n) => ({
				id: topic.id,
				vector: units[n].map((x, i) => x - mean[i]),
			})),
		};
	})().catch(() => null);

	return loading;
}
