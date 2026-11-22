import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { REPORT_NOTE_MAX_LENGTH, REPORT_REASONS, type ReportReason } from '@the-scroll/types';
import { Button } from '../../elements/Button';
import { useToast } from '../../providers/ToastContext';
import { api, getApiError } from '../../scripts/api';
import { Popup } from '../Popup';

export interface ReportPopupProps {
	postID: string;
	isOpen: boolean;
	onClose: () => void;
}

/** Flags a post to the moderators: a reason from a short list and an optional note. */
export function ReportPopup({ postID, isOpen, onClose }: ReportPopupProps) {
	const { t } = useTranslation();
	const { show } = useToast();
	const [reason, setReason] = useState<ReportReason | null>(null);
	const [note, setNote] = useState('');
	const [isBusy, setIsBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const close = () => {
		setReason(null);
		setNote('');
		setError(null);
		onClose();
	};

	const send = async () => {
		if (!reason) {
			return;
		}

		setIsBusy(true);
		setError(null);

		try {
			await api.posts.report(postID, { reason, note: note.trim() || undefined });
			show({ kind: 'success', message: t('toast.reported') });
			close();
		} catch (caught) {
			const { code } = getApiError(caught);
			setError(
				code === 'tooManyReports'
					? t('post.reportTooMany')
					: code === 'postNotFound'
						? t('post.reportGone')
						: t('post.reportError'),
			);
		} finally {
			setIsBusy(false);
		}
	};

	return (
		<Popup
			isOpen={isOpen}
			onClose={close}
			title={t('post.reportTitle')}
			footer={
				<>
					<Button
						type='button'
						onClick={close}
						disabled={isBusy}
					>
						{t('common.cancel')}
					</Button>
					<Button
						type='button'
						onClick={() => void send()}
						disabled={isBusy || !reason}
					>
						{isBusy ? '...' : t('post.reportSend')}
					</Button>
				</>
			}
		>
			<div className='flex flex-col gap-2'>
				<p className='text-sm text-muted'>{t('post.reportHint')}</p>
				<fieldset className='flex flex-col gap-1'>
					<legend className='sr-only'>{t('post.reportTitle')}</legend>
					{REPORT_REASONS.map((option) => (
						<label
							key={option}
							className='flex items-center gap-2 text-sm cursor-pointer'
						>
							<input
								type='radio'
								name='report-reason'
								checked={reason === option}
								onChange={() => setReason(option)}
							/>
							{t(`post.reportReasons.${option}`)}
						</label>
					))}
				</fieldset>
				<textarea
					value={note}
					maxLength={REPORT_NOTE_MAX_LENGTH}
					onChange={(event) => setNote(event.target.value)}
					placeholder={t('post.reportNote')}
					aria-label={t('post.reportNote')}
					rows={3}
					className='w-full bg-transparent border border-line px-2 py-1 text-sm text-main placeholder:text-muted outline-none focus:border-accent'
				/>
				{error && (
					<span
						role='alert'
						className='text-red-500 text-sm'
					>
						{error}
					</span>
				)}
			</div>
		</Popup>
	);
}
