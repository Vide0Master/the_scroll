import { randomUUID } from 'node:crypto';
import { prisma as userDb } from '../../../services/user-service/src/lib/prisma';
import { prisma as postDb } from '../../../services/post-service/src/lib/prisma';
import { createRandom } from './rng';
import { composeReply, type Lang } from './topics';
import type { Manifest } from './seed';

// Makes the data look lived in: views, likes, bookmarks, reposts, replies and follows between the
// synthetic people. People react mostly to posts of their own topics, and some posts are simply
// more appealing than others, so a few collect many likes and most collect few.
//
// Replies have no vector pointer (the feed is built from root posts); everything else is rows.

const CHUNK = 5000;

async function insertAll<T>(rows: T[], insert: (chunk: T[]) => Promise<unknown>) {
	for (let i = 0; i < rows.length; i += CHUNK) {
		await insert(rows.slice(i, i + CHUNK));
	}
}

export async function seedInteractions(
	manifest: Manifest,
	random: ReturnType<typeof createRandom>,
) {
	const now = manifest.seededAt;
	const at = (from: number) => new Date(from + random.next() * (now - from));
	// 0.25 to about 2.4: a long tail of popular posts.
	const appeal = new Map(
		manifest.posts.map((post) => [post.postID, 0.25 + random.next() ** 2 * 2.2]),
	);

	const views: { postID: string; userID: string; createdAt: Date }[] = [];
	const likes: typeof views = [];
	const bookmarks: typeof views = [];
	const reposts: typeof views = [];
	const replies: {
		postID: string;
		authorID: string;
		parentPostID: string;
		content: string;
		createdAt: Date;
	}[] = [];

	for (const user of manifest.users) {
		for (const post of manifest.posts) {
			if (post.authorID === user.userID) {
				continue;
			}

			const matches = user.topics.includes(post.topic);
			const pull = appeal.get(post.postID)!;

			if (random.next() >= Math.min(1, (matches ? 0.45 : 0.06) * pull)) {
				continue;
			}

			const seen = at(post.createdAt);
			views.push({ postID: post.postID, userID: user.userID, createdAt: seen });

			if (random.next() >= Math.min(1, (matches ? 0.3 : 0.015) * pull)) {
				continue;
			}

			const liked = new Date(seen.getTime() + random.next() * 3600_000);
			likes.push({ postID: post.postID, userID: user.userID, createdAt: liked });

			if (random.next() < 0.12) {
				bookmarks.push({ postID: post.postID, userID: user.userID, createdAt: liked });
			}

			if (random.next() < 0.06) {
				reposts.push({ postID: post.postID, userID: user.userID, createdAt: liked });
			}

			if (random.next() < 0.05) {
				replies.push({
					postID: randomUUID(),
					authorID: user.userID,
					parentPostID: post.postID,
					content: composeReply(post.topic, user.lang as Lang, random.int),
					createdAt: new Date(liked.getTime() + random.next() * 3 * 3600_000),
				});
			}
		}
	}

	// Posts first (replies point at them), then the rows that point at posts.
	await insertAll(replies, (data) => postDb.post.createMany({ data }));
	await insertAll(views, (data) => postDb.postView.createMany({ data, skipDuplicates: true }));
	await insertAll(likes, (data) => postDb.postLike.createMany({ data, skipDuplicates: true }));
	await insertAll(bookmarks, (data) =>
		postDb.bookmark.createMany({ data, skipDuplicates: true }),
	);
	await insertAll(reposts, (data) => postDb.repost.createMany({ data, skipDuplicates: true }));

	// Follows: mostly people of the same main topic, some from anywhere.
	const byTopic = new Map<string, string[]>();
	for (const user of manifest.users) {
		byTopic.set(user.topics[0], [...(byTopic.get(user.topics[0]) ?? []), user.userID]);
	}

	const follows = new Map<string, { followerID: string; followeeID: string; createdAt: Date }>();
	for (const user of manifest.users) {
		const wanted = 4 + random.int(11);

		for (let n = 0; n < wanted; n++) {
			const pool =
				random.next() < 0.7
					? byTopic.get(user.topics[0])!
					: manifest.users.map((u) => u.userID);
			const followeeID = random.pick(pool);

			if (followeeID !== user.userID) {
				follows.set(`${user.userID}:${followeeID}`, {
					followerID: user.userID,
					followeeID,
					createdAt: new Date(now - random.next() * 14 * 24 * 3600_000),
				});
			}
		}
	}
	await insertAll([...follows.values()], (data) =>
		userDb.follow.createMany({ data, skipDuplicates: true }),
	);

	return {
		views: views.length,
		likes: likes.length,
		bookmarks: bookmarks.length,
		reposts: reposts.length,
		replies: replies.length,
		follows: follows.size,
	};
}
