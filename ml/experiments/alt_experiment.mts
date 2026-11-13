/**
 * Short image descriptions (alt texts) as the only signal of an image post: does search still work?
 *
 *     npx tsx ml/experiments/alt_experiment.mts ml/results/alt.json
 *
 * ml/eval/alt.tsv: 120 hand-written one-line descriptions (40 topics x 3, several languages).
 * ml/eval/topics.tsv: the 200 posts of the same 40 topics. Vectors come from the student the way
 * the browser makes them. Scores are over 40 classes (chance 0.025); 120 descriptions give a
 * standard error of about 0.04.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createVerifier } from '../../services/vector-service/src/lib/verifier';

const load = (file: string) =>
	readFileSync(file, 'utf8')
		.trim()
		.split('\n')
		.map((l) => l.split('\t'));
const postRows = load('ml/eval/topics.tsv');
const altRows = load('ml/eval/alt.tsv');
const embed = createVerifier('services/frontend-service/public/models/scroll-student-v4');
const vec = async (text: string) => embed(text);

const posts = {
	topic: postRows.map((r) => r[0]),
	lang: postRows.map((r) => r[1]),
	text: postRows.map((r) => r[2]),
};
const alts = {
	topic: altRows.map((r) => r[0]),
	lang: altRows.map((r) => r[1]),
	text: altRows.map((r) => r[2]),
};
const postVec = await Promise.all(posts.text.map(vec));
const altVec = await Promise.all(alts.text.map(vec));
const dot = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * b[i], 0);
const unit = (v: number[]) => v.map((x) => x / Math.hypot(...v));
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** Ranks `docs` for `query`, best first, optionally skipping some. */
const rank = (query: number[], docs: number[][], skip: (i: number) => boolean = () => false) =>
	docs
		.map((d, i) => ({ i, s: dot(query, d) }))
		.filter(({ i }) => !skip(i))
		.sort((a, b) => b.s - a.s);

const nnAccuracy = (
	queries: number[][],
	queryTopic: string[],
	docs: number[][],
	docTopic: string[],
	skip: (q: number, d: number) => boolean = () => false,
) =>
	mean(
		queries.map((q, n) =>
			docTopic[rank(q, docs, (d) => skip(n, d))[0].i] === queryTopic[n] ? 1 : 0,
		),
	);
const precisionAt = (
	k: number,
	queries: number[][],
	queryTopic: string[],
	docs: number[][],
	docTopic: string[],
	skip: (q: number, d: number) => boolean = () => false,
) =>
	mean(
		queries.map((q, n) =>
			mean(
				rank(q, docs, (d) => skip(n, d))
					.slice(0, k)
					.map(({ i }) => (docTopic[i] === queryTopic[n] ? 1 : 0)),
			),
		),
	);

const result: Record<string, number> = {};
const sameSlot = (a: number, b: number) => a === b;

// Reference: a whole post as the query, other posts as documents.
result.postToPost_nn = nnAccuracy(postVec, posts.topic, postVec, posts.topic, sameSlot);
result.postToPost_p5 = precisionAt(5, postVec, posts.topic, postVec, posts.topic, sameSlot);

// An image post found by a text post (a person who liked posts of a topic meets image posts of it).
result.postToAlt_nn = nnAccuracy(postVec, posts.topic, altVec, alts.topic);
result.postToAlt_p5 = precisionAt(5, postVec, posts.topic, altVec, alts.topic);
// The other way: the description as the query, posts as documents.
result.altToPost_nn = nnAccuracy(altVec, alts.topic, postVec, posts.topic);
result.altToPost_p5 = precisionAt(5, altVec, alts.topic, postVec, posts.topic);
result.altToPost_nn_otherLanguage = nnAccuracy(
	altVec,
	alts.topic,
	postVec,
	posts.topic,
	(q, d) => alts.lang[q] === posts.lang[d],
);
// Image posts among image posts.
result.altToAlt_nn = nnAccuracy(altVec, alts.topic, altVec, alts.topic, sameSlot);
result.altToAlt_p2 = precisionAt(2, altVec, alts.topic, altVec, alts.topic, sameSlot);

// Text plus the description of its own topic (a truthful alt) or of another topic (a false one).
const own = (i: number) =>
	alts.text.findIndex(
		(_, a) => alts.topic[a] === posts.topic[i] && alts.lang[a] !== posts.lang[i],
	);
// A false description comes from a topic 13 places further in the list: some are close in meaning, most are not.
const topicList = [...new Set(posts.topic)];
const falseTopicOf = (i: number) =>
	topicList[(topicList.indexOf(posts.topic[i]) + 13) % topicList.length];
const other = (i: number) =>
	alts.text.findIndex(
		(_, a) => alts.topic[a] === falseTopicOf(i) && alts.lang[a] !== posts.lang[i],
	);
const withAlt = async (pick: (i: number) => number) =>
	Promise.all(posts.text.map((t, i) => vec(`${t}\n\n${alts.text[pick(i)]}`)));
const truthful = await withAlt(own);
const forged = await withAlt(other);

// The query carries the description, the documents are plain posts: no shared caption can make two posts look alike.
result.textPlusTruthful_nn = nnAccuracy(truthful, posts.topic, postVec, posts.topic, sameSlot);
result.textOnly_nn = result.postToPost_nn;
result.textPlusForged_nn = nnAccuracy(forged, posts.topic, postVec, posts.topic, sameSlot);
result.cosine_textVsTruthful = mean(postVec.map((v, i) => dot(v, truthful[i])));
result.cosine_textVsForged = mean(postVec.map((v, i) => dot(v, forged[i])));

// Does a false description pull a post towards the false topic? Compared with the centroid of each topic's posts.
const topics = [...new Set(posts.topic)];
const centroid = Object.fromEntries(
	topics.map((t) => [
		t,
		unit(
			postVec
				.filter((_, i) => posts.topic[i] === t)
				.reduce((s, v) => s.map((x, k) => x + v[k]), new Array(postVec[0].length).fill(0)),
		),
	]),
);
result.forgedPullsToFalseTopic = mean(
	posts.topic.map((t, i) => {
		const falseTopic = falseTopicOf(i);
		return dot(forged[i], centroid[falseTopic]) > dot(forged[i], centroid[t]) ? 1 : 0;
	}),
);
result.textOnlyCloserToFalseTopic = mean(
	posts.topic.map((t, i) => {
		const falseTopic = falseTopicOf(i);
		return dot(postVec[i], centroid[falseTopic]) > dot(postVec[i], centroid[t]) ? 1 : 0;
	}),
);

for (const [k, v] of Object.entries(result)) console.log(k.padEnd(34), v.toFixed(3));
writeFileSync(
	process.argv[2],
	JSON.stringify(
		{
			posts: posts.text.length,
			descriptions: alts.text.length,
			topics: topics.length,
			...result,
		},
		null,
		2,
	),
);
