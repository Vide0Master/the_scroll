/**
 * B.5: one averaged interest vector against several interest vectors, on synthetic people.
 *
 *     npx tsx ml/experiments/profile_experiment.mts ml/results/profile.json
 *
 * The 200 posts of ml/eval/topics.tsv (40 topics x 5, 9 languages) are embedded by the student
 * the way the browser does it (the server's verifier runs the same weights). A synthetic person
 * likes some posts of a few topics; what they have not seen of those topics is the relevant set.
 * Both profiles search with the same number of results (30); only the vector part of the feed is
 * scored, the chronological third is random by construction.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createVerifier } from '../../services/vector-service/src/lib/verifier';
import {
	applySignal,
	queryPlan,
	type InterestProfile,
} from '../../services/frontend-service/src/scripts/interest/profile';

const MODEL_ID = 'scroll-student-v4-q8';
const BUDGET = 30;
const USERS = 300;
const NOW = 1_000_000_000;
const JOIN = Number(process.env.JOIN ?? 0.55);

const rows = readFileSync('ml/eval/topics.tsv', 'utf8')
	.trim()
	.split('\n')
	.map((line) => line.split('\t'));
const topicOf = rows.map(([topic]) => topic);
const topics = [...new Set(topicOf)];

const embed = createVerifier('services/frontend-service/public/models/scroll-student-v4');
const vectors: number[][] = [];
for (const [, , text] of rows) {
	vectors.push(await embed(text));
}

// Mulberry32, so a run can be repeated.
let seed = 7;
const random = () => {
	seed = (seed + 0x6d2b79f5) | 0;
	let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
	t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
	return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const shuffled = <T,>(items: T[]) =>
	items
		.map((item) => ({ item, key: random() }))
		.sort((a, b) => a.key - b.key)
		.map(({ item }) => item);

const dot = (a: number[], b: number[]) => a.reduce((sum, x, i) => sum + x * b[i], 0);
const nearest = (query: number[], exclude: Set<number>, count: number) =>
	vectors
		.map((vector, index) => ({ index, score: dot(query, vector) }))
		.filter(({ index }) => !exclude.has(index))
		.sort((a, b) => b.score - a.score)
		.slice(0, count)
		.map(({ index }) => index);

/** How much a theme is liked: all three posts liked and replied to, three liked, or one liked. */
const INTENSITY = {
	heavy: { posts: 3, replies: true },
	medium: { posts: 3, replies: false },
	light: { posts: 1, replies: false },
};
type Level = keyof typeof INTENSITY;

const SCENARIOS: Record<string, Level[]> = {
	'1 theme': ['heavy'],
	'2 themes, equal': ['heavy', 'heavy'],
	'2 themes, 3:1': ['heavy', 'light'],
	'3 themes, mixed': ['heavy', 'medium', 'light'],
	'4 themes, mixed': ['heavy', 'heavy', 'medium', 'light'],
	'5 themes, mixed': ['heavy', 'heavy', 'medium', 'medium', 'light'],
};

const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;

function run(levels: Level[]) {
	const sums = { single: [] as number[][], multi: [] as number[][] };

	for (let u = 0; u < USERS; u++) {
		const chosen = shuffled(topics).slice(0, levels.length);
		const liked = new Set<number>();
		let profile: InterestProfile | null = null;
		const single = new Array<number>(vectors[0].length).fill(0);

		// Signals in random order, as a person would meet the posts.
		const events: { index: number; signal: 'like' | 'reply' }[] = [];
		chosen.forEach((topic, n) => {
			const level = INTENSITY[levels[n]];
			const own = shuffled(
				topicOf.map((t, i) => (t === topic ? i : -1)).filter((i) => i >= 0),
			);
			for (const index of own.slice(0, level.posts)) {
				liked.add(index);
				events.push({ index, signal: 'like' });
				if (level.replies) {
					events.push({ index, signal: 'reply' });
				}
			}
		});
		for (const { index, signal } of shuffled(events)) {
			profile = applySignal(profile, signal, vectors[index], MODEL_ID, NOW, undefined, JOIN);
			const weight = signal === 'like' ? 1 : 1.5;
			vectors[index].forEach((x, i) => (single[i] += weight * x));
		}

		const relevant = chosen.map((topic) =>
			topicOf.map((t, i) => (t === topic && !liked.has(i) ? i : -1)).filter((i) => i >= 0),
		);
		const norm = Math.hypot(...single);
		const results = {
			single: nearest(
				single.map((x) => x / norm),
				liked,
				BUDGET,
			),
			multi: [] as number[],
		};
		const plan = queryPlan(profile, NOW, BUDGET);
		const seen = new Set(liked);

		for (const query of plan ?? []) {
			for (const index of nearest(query.vector, seen, query.limit)) {
				seen.add(index);
				results.multi.push(index);
			}
		}

		for (const kind of ['single', 'multi'] as const) {
			const found = new Set(results[kind]);
			const perTheme = relevant.map(
				(own) => own.filter((i) => found.has(i)).length / own.length,
			);
			const inTheme = [...found].filter((i) => chosen.includes(topicOf[i])).length;
			sums[kind].push([
				mean(perTheme),
				Math.min(...perTheme),
				inTheme / Math.max(1, found.size),
				found.size,
			]);
		}
	}

	const summary = (kind: 'single' | 'multi') => ({
		recallPerTheme: mean(sums[kind].map((r) => r[0])),
		weakestTheme: mean(sums[kind].map((r) => r[1])),
		shareInThemes: mean(sums[kind].map((r) => r[2])),
		results: mean(sums[kind].map((r) => r[3])),
	});

	return { single: summary('single'), multi: summary('multi') };
}

const output: Record<string, unknown> = {};
for (const [name, levels] of Object.entries(SCENARIOS)) {
	output[name] = run(levels);
	const { single, multi } = output[name] as ReturnType<typeof run>;
	console.log(
		`${name.padEnd(18)} recall ${single.recallPerTheme.toFixed(2)} -> ${multi.recallPerTheme.toFixed(2)}, ` +
			`weakest theme ${single.weakestTheme.toFixed(2)} -> ${multi.weakestTheme.toFixed(2)}, ` +
			`in themes ${single.shareInThemes.toFixed(2)} -> ${multi.shareInThemes.toFixed(2)}`,
	);
}
writeFileSync(
	process.argv[2],
	JSON.stringify({ users: USERS, budget: BUDGET, scenarios: output }, null, 2),
);
