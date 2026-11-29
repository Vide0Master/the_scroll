import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { FeedPost } from '@the-scroll/types';
import { VectorFingerprint } from '../../elements/VectorFingerprint';
import { embedPost } from '../../scripts/embedding/client';
import { matchInterests, type InterestMatch } from '../../scripts/interest/profile';
import { loadProfile } from '../../scripts/interest/store';

type Loaded =
	| { status: 'loading' }
	| { status: 'unavailable' }
	| { status: 'ready'; vector: number[]; matches: InterestMatch[] };

/**
 * Shows, under a post the vector search picked, the post's vector as a fingerprint and how close
 * it is to each of the viewer's interests. Everything is computed here: the text is embedded on
 * the device and the profile is read from it, so neither the vector nor the profile is sent anywhere.
 */
export function PostMatchPanel({ post, userID }: { post: FeedPost; userID: string }) {
	const { t } = useTranslation();
	const [loaded, setLoaded] = useState<Loaded>({ status: 'loading' });

	useEffect(() => {
		let isCurrent = true;

		(async () => {
			const embedding = await embedPost(post.content);
			const profile = await loadProfile(userID).catch(() => null);

			if (isCurrent) {
				setLoaded(
					embedding
						? {
								status: 'ready',
								vector: embedding.vector,
								matches: matchInterests(
									profile,
									embedding.vector,
									embedding.modelID,
									Date.now(),
								),
							}
						: { status: 'unavailable' },
				);
			}
		})();

		return () => {
			isCurrent = false;
		};
	}, [post.content, userID]);

	return (
		<section
			aria-label={t('post.matchTitle')}
			data-testid='match-panel'
			className='relative mt-2 border border-line p-3 text-xs'
		>
			<h3 className='font-mono uppercase tracking-wide'>{t('post.matchTitle')}</h3>
			<p className='mt-1 text-muted'>{t('post.matchHint')}</p>

			{loaded.status === 'loading' && (
				<p className='mt-2 text-muted'>{t('post.matchLoading')}</p>
			)}
			{loaded.status === 'unavailable' && (
				<p className='mt-2 text-muted'>{t('post.matchUnavailable')}</p>
			)}
			{loaded.status === 'ready' && (
				<div className='mt-3 flex flex-wrap gap-4'>
					<VectorFingerprint
						vector={loaded.vector}
						label={t('post.matchTitle')}
					/>
					<div className='min-w-48 flex-1'>
						{loaded.matches.length === 0 && (
							<p className='text-muted'>{t('post.matchNoProfile')}</p>
						)}
						<ul className='space-y-2'>
							{loaded.matches.map((match) => (
								<li key={match.rank}>
									<div className='flex justify-between font-mono'>
										<span>{t('post.matchInterest', { rank: match.rank })}</span>
										<span className='text-muted'>
											{t(`post.matchStates.${match.state}`)} ·{' '}
											{match.cosine.toFixed(2)}
										</span>
									</div>
									<div className='mt-1 h-1.5 border border-line'>
										<div
											className='h-full bg-accent'
											style={{ width: `${Math.max(0, match.cosine) * 100}%` }}
										/>
									</div>
								</li>
							))}
						</ul>
					</div>
				</div>
			)}
		</section>
	);
}
