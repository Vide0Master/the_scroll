import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import type { ViolationItem } from '@the-scroll/types';
import { Button } from '../../elements/Button';
import { api } from '../../scripts/api';
import { postPath, profilePath } from '../../scripts/routes';

/**
 * The ledger of forged vectors, newest first. A moderator can withdraw a violation: it stays in
 * the list, marked, and stops counting towards the author's penalty.
 */
export function AdminViolations() {
	const { t } = useTranslation();
	const [rows, setRows] = useState<ViolationItem[] | null>(null);
	const [hasError, setHasError] = useState(false);
	const [failedID, setFailedID] = useState<string | null>(null);

	useEffect(() => {
		let isActive = true;

		api.posts
			.violations()
			.then((response) => isActive && setRows(response.violations ?? []))
			.catch(() => isActive && setHasError(true));

		return () => {
			isActive = false;
		};
	}, []);

	const withdraw = async (id: string) => {
		setFailedID(null);

		try {
			await api.posts.cancelViolation(id);
			setRows(
				(current) =>
					current?.map((row) =>
						row.id === id ? { ...row, cancelledAt: new Date().toISOString() } : row,
					) ?? null,
			);
		} catch {
			setFailedID(id);
		}
	};

	if (hasError) {
		return <div className='p-4 text-sm text-red-500'>{t('admin.loadError')}</div>;
	}

	if (rows?.length === 0) {
		return (
			<div className='p-8 text-center text-sm text-muted'>{t('admin.violations.empty')}</div>
		);
	}

	const withdrawn = rows?.filter((row) => row.cancelledAt).length ?? 0;

	return (
		<>
			{rows && (
				<p className='border-b border-line px-4 py-2 font-mono text-xs uppercase tracking-wide text-muted'>
					{t('admin.violations.summary', {
						counted: rows.length - withdrawn,
						withdrawn,
					})}
				</p>
			)}
			<ul className='divide-y divide-line border-b border-line'>
				{rows?.map((row) => (
					<li
						key={row.id}
						data-testid='violation'
						className='flex flex-wrap items-center justify-between gap-3 px-4 py-3'
					>
						<div className={`min-w-0 text-sm ${row.cancelledAt ? 'opacity-60' : ''}`}>
							{row.author ? (
								<Link
									to={profilePath(row.author.userName)}
									className='font-mono uppercase tracking-wide hover:text-accent'
								>
									@{row.author.userName}
								</Link>
							) : (
								<span className='text-muted'>
									{t('admin.violations.deletedAuthor')}
								</span>
							)}
							<p className='font-mono text-xs uppercase text-muted'>
								{t(
									`admin.violations.sources.${row.source === 'AUTO' ? 'auto' : 'audit'}`,
								)}
								{row.cosine !== null &&
									` · ${t('admin.violations.cosine', { value: row.cosine.toFixed(2) })}`}
								{` · ${new Date(row.createdAt).toLocaleString()}`}
							</p>
							<Link
								to={postPath(row.postID)}
								className='font-mono text-xs text-accent hover:underline'
							>
								{row.postID.slice(0, 8)}
							</Link>
						</div>
						{row.cancelledAt ? (
							<span className='font-mono text-xs uppercase tracking-wide text-muted'>
								{t('admin.violations.withdrawn')}
							</span>
						) : (
							<div className='flex items-center gap-2'>
								{failedID === row.id && (
									<span className='text-sm text-red-500'>
										{t('admin.violations.withdrawFailed')}
									</span>
								)}
								<Button
									type='button'
									onClick={() => void withdraw(row.id)}
								>
									{t('admin.violations.withdraw')}
								</Button>
							</div>
						)}
					</li>
				))}
			</ul>
		</>
	);
}
