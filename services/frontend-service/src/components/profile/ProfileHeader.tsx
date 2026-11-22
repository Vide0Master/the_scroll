import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { FollowStats, UserProfile } from '@the-scroll/types';
import { Avatar } from '../../elements/Avatar';
import { Button } from '../../elements/Button';
import { ProfileBanner } from './ProfileBanner';
import { RoleBadges } from './RoleBadges';

export interface ProfileHeaderProps {
	profile: Pick<
		UserProfile,
		| 'userName'
		| 'visibleName'
		| 'avatarUrl'
		| 'bannerUrl'
		| 'bannerGradient'
		| 'roles'
		| 'isBanned'
	> & { createdAt: string | Date };
	isOwnProfile: boolean;
	/** Follower counts and whether the viewer follows; null while unknown. */
	stats: FollowStats | null;
	/** Follow or unfollow; the profile page owns the request. Omitted for guests. */
	onToggleFollow?: () => void;
	/** Block/unblock and mute/unmute; omitted for guests and on one's own profile. */
	onToggleBlock?: () => void;
	onToggleMute?: () => void;
}

export function ProfileHeader({
	profile,
	isOwnProfile,
	stats,
	onToggleFollow,
	onToggleBlock,
	onToggleMute,
}: ProfileHeaderProps) {
	const {
		userName,
		visibleName,
		avatarUrl,
		bannerUrl,
		bannerGradient,
		roles,
		isBanned,
		createdAt,
	} = profile;
	const { t, i18n } = useTranslation();
	const navigate = useNavigate();
	const locale = i18n.language.startsWith('ua') ? 'uk' : i18n.language;
	const date = new Date(createdAt);
	const joined = Number.isNaN(date.getTime())
		? ''
		: new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(date);

	return (
		<div className='border-b border-line'>
			<ProfileBanner
				bannerUrl={bannerUrl}
				bannerGradient={bannerGradient}
			/>

			<div className='px-4 pb-4'>
				<div className='flex items-start justify-between'>
					{/* A picture sits directly on the banner (no frame) so its transparency shows. */}
					<div
						className={`-mt-14 ${avatarUrl ? '' : 'border-4 border-surface bg-surface'}`}
					>
						<Avatar
							name={visibleName || userName}
							src={avatarUrl}
							size='xl'
						/>
					</div>
					{isOwnProfile ? (
						<Button
							onClick={() => navigate('/settings/profile')}
							className='mt-3'
						>
							{t('profile.editProfile')}
						</Button>
					) : (
						<Button
							onClick={onToggleFollow}
							disabled={!stats || stats.isBlockedByMe || stats.hasBlockedMe}
							className='mt-3'
						>
							{t(stats?.isFollowing ? 'profile.unfollow' : 'profile.follow')}
						</Button>
					)}
				</div>

				<h2 className='mt-2 text-xl font-bold truncate'>{visibleName || userName}</h2>
				<div className='font-mono text-muted truncate'>@{userName}</div>
				<RoleBadges roles={roles ?? []} />
				{isBanned && (
					<div className='mt-2 inline-block px-2 py-0.5 border border-red-500 font-mono text-[11px] font-semibold uppercase tracking-wider text-red-500'>
						{t('profile.blocked')}
					</div>
				)}
				{stats?.isBlockedByMe && (
					<div className='mt-2 text-sm text-muted'>{t('profile.youBlocked')}</div>
				)}
				{stats?.hasBlockedMe && (
					<div className='mt-2 text-sm text-muted'>{t('profile.blockedYou')}</div>
				)}
				{!isOwnProfile && stats && (onToggleMute || onToggleBlock) && (
					<div className='mt-2 flex gap-4 font-mono text-xs lowercase text-muted'>
						{!stats.isBlockedByMe && !stats.hasBlockedMe && (
							<Link
								to={`/messages/${userName}`}
								className='hover:underline'
							>
								[{t('profile.message')}]
							</Link>
						)}
						{onToggleMute && (
							<button
								type='button'
								onClick={onToggleMute}
								className='bg-none border-none p-0 font-mono hover:underline cursor-pointer'
							>
								[{t(stats.isMutedByMe ? 'profile.unmute' : 'profile.mute')}]
							</button>
						)}
						{onToggleBlock && (
							<button
								type='button'
								onClick={onToggleBlock}
								className='bg-none border-none p-0 font-mono hover:underline cursor-pointer'
							>
								[{t(stats.isBlockedByMe ? 'profile.unblock' : 'profile.block')}]
							</button>
						)}
					</div>
				)}
				{joined && (
					<div className='mt-2 font-mono text-sm text-muted'>
						{t('profile.joined', { date: joined })}
					</div>
				)}

				{/* Read-only for now: there is no page listing the accounts behind the numbers. */}
				<div className='mt-2 flex gap-4 text-sm'>
					<span>
						<b>{stats?.followingCount ?? 0}</b>{' '}
						<span className='font-mono text-xs uppercase tracking-wide text-muted'>
							{t('profile.following')}
						</span>
					</span>
					<span>
						<b>{stats?.followerCount ?? 0}</b>{' '}
						<span className='font-mono text-xs uppercase tracking-wide text-muted'>
							{t('profile.followers')}
						</span>
					</span>
				</div>
			</div>
		</div>
	);
}
