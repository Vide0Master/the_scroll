import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SettingsSection } from '../../../components/layout/SettingsSection';
import { Button } from '../../../elements/Button';
import { VectorFingerprint } from '../../../elements/VectorFingerprint';
import { useCurrentUser } from '../../../providers/AuthContext';
import { guessTopics, loadTopicVectors, type TopicSet } from '../../../scripts/interest/naming';
import {
	describeInterests,
	renameInterest,
	type InterestProfile,
	type InterestView,
} from '../../../scripts/interest/profile';
import { loadProfile, saveProfile } from '../../../scripts/interest/store';

interface Loaded {
	profile: InterestProfile | null;
	/** Null while the topic vectors are made, or when there is no model. */
	topics: TopicSet | null;
	/** When the profile was read: the strengths are faded to this moment. */
	now: number;
}

/**
 * The person's own interests, read from the profile on this device: what each is about (named by
 * the nearest topics, the hashtags behind it, or a name they typed), how strong it is, and a
 * fingerprint of its direction. Nothing here is sent anywhere.
 */
export default function InterestsSettings() {
	const { t } = useTranslation();
	const { user } = useCurrentUser();
	const userID = user?.userID;
	const [loaded, setLoaded] = useState<Loaded | null>(null);
	const [drafts, setDrafts] = useState<Record<number, string>>({});

	useEffect(() => {
		if (!userID) {
			return;
		}

		let isCurrent = true;

		(async () => {
			const profile = await loadProfile(userID).catch(() => null);

			if (isCurrent) {
				setLoaded({ profile, topics: null, now: Date.now() });
			}

			const topics = profile ? await loadTopicVectors() : null;

			if (isCurrent && topics) {
				setLoaded({ profile, topics, now: Date.now() });
			}
		})();

		return () => {
			isCurrent = false;
		};
	}, [userID]);

	const profile = loaded?.profile ?? null;
	const interests: InterestView[] = profile
		? describeInterests(profile, profile.modelID, loaded?.now ?? 0)
		: [];

	const rename = async (index: number) => {
		if (!userID || !profile) {
			return;
		}

		const next = renameInterest(profile, index, drafts[index] ?? '');
		await saveProfile(userID, next);
		setLoaded({ profile: next, topics: loaded?.topics ?? null, now: loaded?.now ?? 0 });
		setDrafts((current) => {
			const rest = { ...current };
			delete rest[index];
			return rest;
		});
	};

	return (
		<SettingsSection title={t('settings.sections.interests')}>
			<p className='p-4 text-sm text-muted'>{t('settings.interests.hint')}</p>

			{loaded && interests.length === 0 && (
				<p className='px-4 pb-4 text-sm text-muted'>{t('settings.interests.empty')}</p>
			)}

			<ul className='divide-y divide-line border-t border-line'>
				{interests.map((interest, rank) => {
					const guessed =
						loaded?.topics && loaded.topics.modelID === profile?.modelID
							? guessTopics(
									interest.vector,
									loaded.topics.topics,
									loaded.topics.mean,
								).map((id) => t(`interests.topics.${id}`))
							: [];
					const title =
						interest.name ??
						(guessed.length > 0
							? guessed.join(' · ')
							: t('settings.interests.unnamed'));

					return (
						<li
							key={interest.index}
							data-testid='interest'
							className='space-y-2 p-4'
						>
							<div className='flex justify-between gap-2 font-mono text-sm uppercase tracking-wide'>
								<span>{title}</span>
								<span className='text-muted'>
									{t(`post.matchStates.${interest.state}`)} ·{' '}
									{interest.strength.toFixed(1)}
								</span>
							</div>
							<p className='font-mono text-xs uppercase text-muted'>
								{t('settings.interests.rank', { rank: rank + 1 })}
								{interest.tags.length > 0 &&
									` · ${interest.tags.map((tag) => `#${tag}`).join(' ')}`}
							</p>
							<VectorFingerprint
								vector={interest.vector}
								label={title}
							/>
							<form
								className='flex gap-2'
								onSubmit={(event) => {
									event.preventDefault();
									void rename(interest.index);
								}}
							>
								<input
									value={drafts[interest.index] ?? interest.name ?? ''}
									onChange={(event) =>
										setDrafts((current) => ({
											...current,
											[interest.index]: event.target.value,
										}))
									}
									maxLength={40}
									aria-label={t('settings.interests.nameLabel')}
									placeholder={t('settings.interests.namePlaceholder')}
									className='min-w-0 flex-1 border border-line bg-transparent px-2 py-1 text-sm'
								/>
								<Button type='submit'>{t('settings.interests.save')}</Button>
							</form>
						</li>
					);
				})}
			</ul>
		</SettingsSection>
	);
}
