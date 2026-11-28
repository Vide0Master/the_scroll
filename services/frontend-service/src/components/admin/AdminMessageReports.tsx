import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { MessageReportItem } from '@the-scroll/types';
import { api } from '../../scripts/api';
import { formatFull } from '../../scripts/time';

/**
 * Reports on direct messages. Moderators read the copy taken when the message was reported (with
 * the few messages before it), never the live conversation.
 */
export function AdminMessageReports() {
	const { t, i18n } = useTranslation();
	const [reports, setReports] = useState<MessageReportItem[] | null>(null);
	const [hasFailed, setHasFailed] = useState(false);

	useEffect(() => {
		let isActive = true;

		api.admin
			.messageReports()
			.then((data) => isActive && setReports(data.reports))
			.catch(() => isActive && setHasFailed(true));

		return () => {
			isActive = false;
		};
	}, []);

	const close = async (id: string) => {
		await api.admin.closeMessageReport(id).catch(() => undefined);
		setReports((current) => current?.filter((report) => report.id !== id) ?? null);
	};

	if (hasFailed) {
		return (
			<p className='px-4 py-6 text-sm text-muted'>{t('admin.messageReports.loadError')}</p>
		);
	}

	if (!reports) {
		return null;
	}

	if (reports.length === 0) {
		return <p className='px-4 py-6 text-sm text-muted'>{t('admin.messageReports.empty')}</p>;
	}

	return (
		<>
			{reports.map((report) => (
				<article
					key={report.id}
					className='flex flex-col gap-2 px-4 py-3 border-b border-line'
				>
					<div className='font-mono text-xs uppercase text-muted'>
						{formatFull(report.createdAt, i18n.language)} ·{' '}
						{t('admin.messageReports.by', { name: report.reporter.userName })} →{' '}
						{report.reported?.userName ?? '?'}
					</div>
					{report.reason && (
						<div className='text-sm'>
							{t('admin.messageReports.reason')}: {report.reason}
						</div>
					)}
					{report.context.map((line, index) => (
						<div
							key={index}
							className='text-sm text-muted whitespace-pre-wrap break-words'
						>
							{line.senderID === report.reported?.userID ? '› ' : '‹ '}
							{line.content}
						</div>
					))}
					<div className='border border-line p-2 whitespace-pre-wrap break-words'>
						{report.content}
					</div>
					<button
						type='button'
						onClick={() => void close(report.id)}
						className='self-start font-mono text-xs lowercase text-muted hover:underline bg-none border-none p-0'
					>
						[{t('admin.messageReports.close')}]
					</button>
				</article>
			))}
		</>
	);
}
