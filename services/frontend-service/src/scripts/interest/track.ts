import { extractHashtags } from '@the-scroll/types';
import { embedPost } from '../embedding/client';
import { applySignal, type PostSource, type Signal } from './profile';
import { loadProfile, saveProfile } from './store';

// Read-modify-write on one stored profile: signals are applied one after another, never in parallel.
let queue: Promise<void> = Promise.resolve();

/**
 * Folds one interaction into the person's profile. Give the post's vector when it is known (a
 * post they just wrote), otherwise its text, which is embedded here on the device. It never
 * throws: a signal lost to a missing model only makes the profile a little slower to learn.
 */
export function trackInteraction(
	userID: string,
	signal: Signal,
	post: ({ vector: number[]; modelID: string } | { text: string }) & { source?: PostSource },
	now: number = Date.now(),
): Promise<void> {
	queue = queue.then(async () => {
		try {
			const embedding = 'text' in post ? await embedPost(post.text) : post;

			if (!embedding) {
				return;
			}

			const profile = await loadProfile(userID);
			await saveProfile(
				userID,
				applySignal(
					profile,
					signal,
					embedding.vector,
					embedding.modelID,
					now,
					post.source && {
						...post.source,
						tags:
							post.source.tags ?? ('text' in post ? extractHashtags(post.text) : []),
					},
				),
			);
		} catch {
			/* see above */
		}
	});

	return queue;
}
