import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import process from 'node:process';
import type { FeedPost } from '@the-scroll/types';
import { searchVectors } from '../../../services/vector-service/src/lib/qdrant';
import {
	applySignal,
	queryPlan,
	type InterestProfile,
	type PostSource,
} from '../../../services/frontend-service/src/scripts/interest/profile';
import {
	limitPerAuthor,
	mixPage,
	rankPosts,
} from '../../../services/frontend-service/src/scripts/interest/rank';
import { loadManifest, MODEL_ID, type Manifest } from './seed';
import { createRandom } from './rng';

// Replays what the feed does for every synthetic person, using the client's own profile, query
// plan, ranking and mixing code, with the vector search and the post list read straight from
// Qdrant and the manifest instead of over HTTP. Each person opens the feed on a number of
// sessions, sees the first page, and reacts like their taste says; afterwards the feed is judged.
//   npm run sim:run [-- --sessions 21 --like 0.5 --noise 0.02 --seed 7]

const flag = (name: string, fallback: number) => {
	const at = process.argv.indexOf(`--${name}`);

	return at >= 0 ? Number(process.argv[at + 1]) : fallback;
};
const SESSIONS = flag('sessions', 21);
const P_LIKE = flag('like', 0.5);
const P_NOISE = flag('noise', 0.02);
const SEED = flag('seed', Date.now() % 100_000);
const PAGE = 30;
const SEARCH_BUDGET = 30;
const MAX_PER_AUTHOR = 3;
const OVERFETCH = 400;
const DAY_MS = 24 * 60 * 60 * 1000;

const manifest: Manifest = loadManifest();
const topicOfPost = new Map(manifest.posts.map((post) => [post.postID, post]));
const topics = [...new Set(manifest.posts.map((post) => post.topic))].sort();
const byTime = [...manifest.posts].sort((a, b) => b.createdAt - a.createdAt);
const asFeedPost = (post: Manifest['posts'][number]) =>
	({
		postID: post.postID,
		authorID: post.authorID,
		createdAt: new Date(post.createdAt).toISOString(),
		likeCount: 0,
		replyCount: 0,
	}) as unknown as FeedPost;

const norm = (v: number[]) => Math.hypot(...v);
const cosine = (a: number[], b: number[]) =>
	a.reduce((sum, x, i) => sum + x * b[i], 0) / (norm(a) * norm(b) || 1);
const centroids = topics.map((topic) => {
	const members = manifest.posts.filter((post) => post.topic === topic);

	return members[0].vector.map((_, i) => members.reduce((s, m) => s + m.vector[i], 0));
});

/** The first page of "For you" at `now`, as the client builds it; `planned` tells if the profile was used. */
async function forYouPage(userID: string, profile: InterestProfile | null, now: number) {
	const visible = byTime.filter((post) => post.createdAt <= now && post.authorID !== userID);
	const recent = visible.slice(0, PAGE).map(asFeedPost);
	const plan = queryPlan(profile, now, SEARCH_BUDGET);

	if (!plan) {
		return { page: recent, planned: false };
	}

	const searches = await Promise.all(
		plan.map(async ({ vector, limit }) => {
			const found = await searchVectors(MODEL_ID, vector, OVERFETCH);
			const candidates = found
				.filter((hit) => {
					const post = topicOfPost.get(hit.postID);

					return post && post.createdAt <= now && post.authorID !== userID;
				})
				.slice(0, limit);
			const scores = new Map(candidates.map((c) => [c.postID, c.score]));

			return rankPosts(
				candidates.map((c) => asFeedPost(topicOfPost.get(c.postID)!)),
				scores,
				now,
			);
		}),
	);

	if (searches.every((posts) => posts.length === 0)) {
		return { page: recent, planned: false };
	}

	return {
		page: limitPerAuthor(mixPage(searches, recent), MAX_PER_AUTHOR, userID),
		planned: true,
	};
}

interface Result {
	userName: string;
	topics: string[];
	precision: number;
	baseline: number;
	found: number;
	recovered: number;
	interests: number;
	plannedFrom: number;
}

async function run(user: Manifest['users'][number], random: ReturnType<typeof createRandom>) {
	const end = manifest.seededAt;
	const start = end - 7 * DAY_MS;
	const step = (end - start) / SESSIONS;
	let profile: InterestProfile | null = null;
	let plannedFrom = -1;

	for (let s = 0; s < SESSIONS; s++) {
		const now = start + (s + 1) * step;
		const { page, planned } = await forYouPage(user.userID, profile, now);

		if (planned && plannedFrom < 0) {
			plannedFrom = s;
		}

		for (const shown of page.slice(0, PAGE)) {
			const post = topicOfPost.get(shown.postID)!;
			const source: PostSource = {
				postID: post.postID,
				authorID: post.authorID,
				isOwn: false,
			};
			profile = applySignal(profile, 'view', post.vector, MODEL_ID, now, source);

			if (random.next() < (user.topics.includes(post.topic) ? P_LIKE : P_NOISE)) {
				profile = applySignal(profile, 'like', post.vector, MODEL_ID, now, source);
			}
		}
	}

	const { page } = await forYouPage(user.userID, profile, end);
	const first = page.slice(0, PAGE);
	const share = (list: FeedPost[]) =>
		list.filter((p) => user.topics.includes(topicOfPost.get(p.postID)!.topic)).length /
		Math.max(1, list.length);
	const chronological = byTime
		.filter((post) => post.authorID !== user.userID)
		.slice(0, PAGE)
		.map(asFeedPost);
	const shownTopics = new Set(first.map((p) => topicOfPost.get(p.postID)!.topic));
	const interestTopics = new Set(
		(profile?.interests ?? []).map((i) => {
			const scores = centroids.map((c) => cosine(i.vector, c));

			return topics[scores.indexOf(Math.max(...scores))];
		}),
	);

	return {
		userName: user.userName,
		topics: user.topics,
		precision: share(first),
		baseline: share(chronological),
		found: user.topics.filter((t) => shownTopics.has(t)).length / user.topics.length,
		recovered: user.topics.filter((t) => interestTopics.has(t)).length / user.topics.length,
		interests: profile?.interests.length ?? 0,
		plannedFrom,
	} satisfies Result;
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
const pct = (x: number) => `${(x * 100).toFixed(0)}%`;

const random = createRandom(SEED);
const results: Result[] = [];

for (const user of manifest.users) {
	results.push(await run(user, random));
}

const sample = createRandom(SEED + 1);
const picked = new Set<number>();
while (picked.size < Math.min(10, results.length)) {
	picked.add(sample.int(results.length));
}

const lines = [
	`# Feed simulation`,
	``,
	`${manifest.users.length} people, ${manifest.posts.length} posts, ${topics.length} topics. ${SESSIONS} sessions each over the last 7 days of the data; like chance ${P_LIKE} on posts of their topics, ${P_NOISE} on others; a view of every post shown. Seed ${SEED}. Judged on the first ${PAGE} posts of the final feed; the baseline is the chronological feed.`,
	``,
	`## Everyone`,
	``,
	`| measure | personalised | chronological |`,
	`|---|---|---|`,
	`| share of the first ${PAGE} posts in the person's topics | ${pct(mean(results.map((r) => r.precision)))} | ${pct(mean(results.map((r) => r.baseline)))} |`,
	`| people with at least half of the page on their topics | ${pct(results.filter((r) => r.precision >= 0.5).length / results.length)} | ${pct(results.filter((r) => r.baseline >= 0.5).length / results.length)} |`,
	``,
	`- own topics that appear on the page: ${pct(mean(results.map((r) => r.found)))}`,
	`- own topics found as an interest of the profile: ${pct(mean(results.map((r) => r.recovered)))}`,
	`- interests in a profile on average: ${mean(results.map((r) => r.interests)).toFixed(1)} (people have 1 to 2 topics)`,
	`- people whose feed never became personal: ${results.filter((r) => r.plannedFrom < 0).length}; the others turned personal on session ${mean(results.filter((r) => r.plannedFrom >= 0).map((r) => r.plannedFrom + 1)).toFixed(1)} on average`,
	``,
	`## Ten random people`,
	``,
	`| person | topics | personalised | chronological | topics on the page | interests | personal from session |`,
	`|---|---|---|---|---|---|---|`,
	...[...picked].map((i) => {
		const r = results[i];

		return `| ${r.userName} | ${r.topics.join(', ')} | ${pct(r.precision)} | ${pct(r.baseline)} | ${pct(r.found)} | ${r.interests} | ${r.plannedFrom < 0 ? '-' : r.plannedFrom + 1} |`;
	}),
	``,
];

const report = lines.join('\n');
console.log(report);
const out = resolve(process.cwd(), 'internal-files/sim-report.md');
mkdirSync(resolve(out, '..'), { recursive: true });
writeFileSync(out, report);
process.exit(0);
