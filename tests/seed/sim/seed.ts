import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import process from 'node:process';
import { embeddingText } from '@the-scroll/embedding';
import { hash } from '../../../services/user-service/src/lib/bcrypt';
import { prisma as userDb } from '../../../services/user-service/src/lib/prisma';
import { prisma as postDb } from '../../../services/post-service/src/lib/prisma';
import { deleteVector, upsertVector } from '../../../services/vector-service/src/lib/qdrant';
import { createWorkerVerifier } from '../../../services/vector-service/src/lib/verifierPool';
import { seedInteractions } from './interact';
import { FIRST, LAST } from './names';
import { createRandom } from './rng';
import { LANGS, TOPICS, compose } from './topics';

// Synthetic people for measuring the feed.
//   npm run seed:sim            adds PER_TOPIC accounts (sim_<name>_<nnnn>) for every topic, each with its own
//                               posts, vectors (embedded with the same model the clients use), and the
//                               views, likes, replies and follows between them
//   npm run seed:sim -- --clean removes them, their posts and their vectors (only `sim_` accounts)
// Accounts have no avatar or banner, so the standard placeholders show. The ground truth (who likes
// which topics, which post is about what) goes to MANIFEST for `simulate.ts`.

export const MODEL_ID = 'scroll-student-v4-q8';
export const MANIFEST = resolve(process.cwd(), 'tests/.results/sim/manifest.json');
const PREFIX = 'sim_';
const PER_TOPIC = 30;
const POSTS_PER_USER = 6;
const DAY_MS = 24 * 60 * 60 * 1000;
const SPAN_DAYS = 14;
const MODEL_DIR = resolve(
	process.cwd(),
	'services/frontend-service/public/models/scroll-student-v4',
);

export interface Manifest {
	seededAt: number;
	users: { userID: string; userName: string; lang: string; topics: string[] }[];
	posts: {
		postID: string;
		authorID: string;
		topic: string;
		createdAt: number;
		vector: number[];
	}[];
}

async function clean() {
	const users = await userDb.user.findMany({
		where: { userName: { startsWith: PREFIX } },
		select: { userID: true },
	});
	const ids = users.map((user) => user.userID);
	const posts = await postDb.post.findMany({
		where: { authorID: { in: ids } },
		select: { postID: true },
	});

	for (const { postID } of posts) {
		await deleteVector(postID);
	}

	// Their likes and views on others' posts, then their own posts (replies included).
	await postDb.postLike.deleteMany({ where: { userID: { in: ids } } });
	await postDb.postView.deleteMany({ where: { userID: { in: ids } } });
	await postDb.bookmark.deleteMany({ where: { userID: { in: ids } } });
	await postDb.repost.deleteMany({ where: { userID: { in: ids } } });
	await postDb.post.deleteMany({ where: { authorID: { in: ids } } });
	await userDb.user.deleteMany({ where: { userID: { in: ids } } });
	rmSync(MANIFEST, { force: true });
	console.log(`Removed ${ids.length} accounts, ${posts.length} posts and their vectors.`);
}

async function seed() {
	if (await userDb.user.findFirst({ where: { userName: { startsWith: PREFIX } } })) {
		console.error('Already seeded. Run with --clean first.');
		process.exit(1);
	}

	const random = createRandom(2026);
	const topics = Object.keys(TOPICS);
	const now = Date.now();
	const password = await hash(`sim-${Math.random()}`);
	const embed = createWorkerVerifier(MODEL_DIR);
	const vectors = new Map<string, number[]>();

	const manifest: Manifest = { seededAt: now, users: [], posts: [] };
	const userRows: {
		userID: string;
		userName: string;
		visibleName: string;
		email: string;
		password: string;
	}[] = [];
	const postRows: { postID: string; authorID: string; content: string; createdAt: Date }[] = [];

	let counter = 0;
	for (const primary of topics) {
		for (let n = 0; n < PER_TOPIC; n++) {
			const lang = random.pick(LANGS);
			const [firstAscii, firstShown] = random.pick(FIRST[lang]);
			const [, lastShown] = random.pick(LAST[lang]);
			const userName = `${PREFIX}${firstAscii}_${String(++counter).padStart(4, '0')}`;
			const userID = randomUUID();
			// A third of the people have a second interest next to the main one.
			const secondary =
				random.next() < 0.35
					? random.pick(topics.filter((topic) => topic !== primary))
					: undefined;

			userRows.push({
				userID,
				userName,
				visibleName: `${firstShown} ${lastShown}`,
				email: `${userName}@example.test`,
				password,
			});
			manifest.users.push({
				userID,
				userName,
				lang,
				topics: secondary ? [primary, secondary] : [primary],
			});

			for (let p = 0; p < POSTS_PER_USER; p++) {
				const roll = random.next();
				// Mostly the main topic, some of the second, now and then something unrelated.
				const topic =
					roll < 0.1
						? random.pick(topics)
						: secondary && roll < 0.35
							? secondary
							: primary;
				const postID = randomUUID();
				const createdAt = new Date(now - random.next() * SPAN_DAYS * DAY_MS);
				postRows.push({
					postID,
					authorID: userID,
					content: compose(topic, lang, random.int),
					createdAt,
				});
				manifest.posts.push({
					postID,
					authorID: userID,
					topic,
					createdAt: createdAt.getTime(),
					vector: [],
				});
			}
		}
	}

	await userDb.user.createMany({ data: userRows });
	await postDb.post.createMany({ data: postRows });

	for (const [i, row] of postRows.entries()) {
		const text = embeddingText(row.content);
		let vector = vectors.get(text);

		if (!vector) {
			vector = await embed(text);
			vectors.set(text, vector);
		}

		manifest.posts[i].vector = vector;
		await upsertVector(MODEL_ID, row.postID, vector, { authorID: row.authorID, audited: true });

		if ((i + 1) % 300 === 0) {
			console.log(`  ${i + 1}/${postRows.length} posts embedded`);
		}
	}

	mkdirSync(resolve(MANIFEST, '..'), { recursive: true });
	writeFileSync(MANIFEST, JSON.stringify(manifest));
	console.log(
		`Added ${userRows.length} accounts and ${postRows.length} posts in ${topics.length} topics.`,
	);
	console.log('Interactions:', await seedInteractions(manifest, random));
}

export const loadManifest = (): Manifest => JSON.parse(readFileSync(MANIFEST, 'utf8'));

if (process.argv[1]?.endsWith('seed.ts')) {
	await (process.argv.includes('--clean') ? clean() : seed());
	await userDb.$disconnect();
	await postDb.$disconnect();
	process.exit(0);
}
