import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { AuthorProfile } from '@the-scroll/types';
import { SettingsSection } from '../../../components/layout/SettingsSection';
import { UserCard } from '../../../components/UserCard';
import { Button } from '../../../elements/Button';
import { useToast } from '../../../providers/ToastContext';
import { api } from '../../../scripts/api';
import { profilePath } from '../../../scripts/routes';
import { forgetAllLists } from '../../../scripts/useInfiniteList';

type Kind = 'blocked' | 'muted';

/** The accounts a person blocked or muted, with a button to lift each. */
export default function BlockedSettings() {
	const { t } = useTranslation();
	const { show } = useToast();
	const [lists, setLists] = useState<Record<Kind, AuthorProfile[]> | null>(null);
	const [hasError, setHasError] = useState(false);

	useEffect(() => {
		let isActive = true;

		api.follows
			.blocks()
			.then((response) => {
				if (isActive) {
					setLists({ blocked: response.blocked ?? [], muted: response.muted ?? [] });
				}
			})
			.catch(() => isActive && setHasError(true));

		return () => {
			isActive = false;
		};
	}, []);

	const lift = async (kind: Kind, userName: string) => {
		try {
			await (kind === 'blocked'
				? api.follows.unblock(userName)
				: api.follows.unmute(userName));
			setLists((current) =>
				current
					? {
							...current,
							[kind]: current[kind].filter((entry) => entry.userName !== userName),
						}
					: current,
			);
			forgetAllLists();
		} catch {
			show({ kind: 'error', message: t('toast.relationFailed') });
		}
	};

	return (
		<SettingsSection title={t('settings.sections.blocked')}>
			{hasError && (
				<div className='p-4 text-sm text-red-500'>{t('settings.blocked.loadError')}</div>
			)}

			{lists &&
				(['blocked', 'muted'] as const).map((kind) => (
					<section
						key={kind}
						className='border-b border-line'
					>
						<h2 className='px-4 pt-4 font-mono text-sm uppercase tracking-wide'>
							{t(`settings.blocked.${kind}Title`)}
						</h2>
						<p className='px-4 pb-2 text-sm text-muted'>
							{t(`settings.blocked.${kind}Hint`)}
						</p>

						{lists[kind].length === 0 && (
							<p className='px-4 pb-4 text-sm text-muted'>
								{t(`settings.blocked.${kind}Empty`)}
							</p>
						)}

						{lists[kind].map((entry) => (
							<div
								key={entry.userID}
								className='flex items-center justify-between gap-2 px-4 py-2'
							>
								<Link
									to={profilePath(entry.userName)}
									className='min-w-0'
								>
									<UserCard
										userName={entry.userName}
										visibleName={entry.visibleName}
										avatarUrl={entry.avatarUrl}
									/>
								</Link>
								<Button
									type='button'
									onClick={() => void lift(kind, entry.userName)}
								>
									{t(kind === 'blocked' ? 'profile.unblock' : 'profile.unmute')}
								</Button>
							</div>
						))}
					</section>
				))}
		</SettingsSection>
	);
}
