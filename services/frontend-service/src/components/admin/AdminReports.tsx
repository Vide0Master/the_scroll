import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ReportedPost } from '@the-scroll/types';
import { Button } from '../../elements/Button';
import { api } from '../../scripts/api';
import { PostCard } from '../PostCard';

/** Posts with open reports, the most reported first; the card's [remove] or [dismiss] closes them. */
export function AdminReports() {
	const { t } = useTranslation();
	const [reports, setReports] = useState<ReportedPost[] | null>(null);
	const [hasError, setHasError] = useState(false);
	const [failedID, setFailedID] = useState<string | null>(null);
	const [audits, setAudits] = useState<Record<string, string>>({});

	useEffect(() => {
		let isActive = true;

		api.posts
			.reports()
			.then((response) => isActive && setReports(response.reports ?? []))
			.catch(() => isActive && setHasError(true));

		return () => {
			isActive = false;
		};
	}, []);

	const drop = (postID: string) =>
		setReports((current) => current?.filter((entry) => entry.post.postID !== postID) ?? null);

	const dismiss = async (postID: string) => {
		setFailedID(null);

		try {
			await api.posts.dismissReports(postID);
			drop(postID);
		} catch {
			setFailedID(postID);
		}
	};

	/** The server recomputes the vector from the text; only a mismatch it finds counts against the author. */
	const audit = async (postID: string) => {
		try {
			const response = await api.posts.audit(postID);
			const text =
				response.result === 'mismatch'
					? t('admin.reports.auditMismatch', { level: response.level ?? 0 })
					: response.result === 'match'
						? t('admin.reports.auditMatch')
						: t('admin.reports.auditUnverifiable');

			setAudits((current) => ({ ...current, [postID]: text }));
		} catch {
			setAudits((current) => ({ ...current, [postID]: t('admin.reports.auditFailed') }));
		}
	};

	if (hasError) {
		return <div className='p-4 text-sm text-red-500'>{t('admin.loadError')}</div>;
	}

	if (reports?.length === 0) {
		return <div className='p-8 text-center text-sm text-muted'>{t('admin.reports.empty')}</div>;
	}

	return (
		<>
			{reports?.map(({ post, count, reasons, notes }) => (
				<div
					key={post.postID}
					className='border-b border-line'
				>
					<div className='px-4 pt-3 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-xs uppercase tracking-wide text-red-500'>
						<span>{t('admin.reports.count', { count })}</span>
						<span className='text-muted normal-case'>
							{Object.entries(reasons)
								.map(([reason, n]) => `${t(`post.reportReasons.${reason}`)} ${n}`)
								.join(', ')}
						</span>
					</div>
					{notes.length > 0 && (
						<ul className='px-4 pt-1 text-xs text-muted list-none'>
							{notes.map((note, index) => (
								<li key={index}>“{note}”</li>
							))}
						</ul>
					)}
					<PostCard
						post={post}
						onChange={(changed) => changed.isDeleted && drop(post.postID)}
					/>
					<div className='px-4 pb-3 flex items-center gap-3'>
						<Button
							type='button'
							onClick={() => void dismiss(post.postID)}
						>
							{t('admin.reports.dismiss')}
						</Button>
						<Button
							type='button'
							onClick={() => void audit(post.postID)}
						>
							{t('admin.reports.audit')}
						</Button>
						{audits[post.postID] && (
							<span className='text-sm text-muted'>{audits[post.postID]}</span>
						)}
						{failedID === post.postID && (
							<span
								role='alert'
								className='text-red-500 text-sm'
							>
								{t('admin.reports.dismissFailed')}
							</span>
						)}
					</div>
				</div>
			))}
		</>
	);
}
