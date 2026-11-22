import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../elements/Button';
import { TextInput } from '../../elements/TextInput';
import { getApiError } from '../../scripts/api';

export interface ChangeIdentityFormProps {
	title: string;
	hint: string;
	/** Label of the new value (name or email). */
	label: string;
	current: string;
	type?: 'text' | 'email';
	/** Whether the typed value is worth sending; the server validates again. */
	isValid: (value: string) => boolean;
	/** Sends the change; rejects with an API error. */
	submit: (value: string, password: string) => Promise<void>;
	/** Shown after a successful send. */
	doneMessage: string;
}

/**
 * One "new value + current password" form for the account's name and email. Both can be changed
 * once a month; the server answers `tooSoon` with the seconds left.
 */
export function ChangeIdentityForm({
	title,
	hint,
	label,
	current,
	type = 'text',
	isValid,
	submit,
	doneMessage,
}: ChangeIdentityFormProps) {
	const { t, i18n } = useTranslation();
	const [value, setValue] = useState('');
	const [password, setPassword] = useState('');
	const [isSending, setIsSending] = useState(false);
	const [message, setMessage] = useState<{ text: string; isError: boolean } | null>(null);

	const onSubmit = async (event: React.FormEvent) => {
		event.preventDefault();
		setIsSending(true);
		setMessage(null);

		try {
			await submit(value.trim(), password);
			setValue('');
			setPassword('');
			setMessage({ text: doneMessage, isError: false });
		} catch (error) {
			const { code, retryAfter } = getApiError(error);
			const text =
				code === 'wrongPassword'
					? t('settings.account.wrongPassword')
					: code === 'tooManyAttempts'
						? t('auth.errors.tooManyAttempts')
						: code === 'tooSoon'
							? t('settings.account.tooSoon', {
									date: new Date(
										Date.now() + (retryAfter ?? 0) * 1000,
									).toLocaleDateString(i18n.language),
								})
							: code === 'usernameTaken' || code === 'emailTaken'
								? t('settings.account.taken')
								: code === 'same'
									? t('settings.account.same')
									: t('auth.errors.network');
			setMessage({ text, isError: true });
		} finally {
			setIsSending(false);
		}
	};

	return (
		<form
			onSubmit={(event) => void onSubmit(event)}
			className='flex flex-col gap-2 px-4 py-4 max-w-sm border-t border-line'
		>
			<div className='font-mono text-sm uppercase tracking-wide'>{title}</div>
			<p className='text-sm text-muted'>{hint}</p>
			<p className='text-sm'>
				<span className='text-muted'>{t('settings.account.now')}: </span>
				{current}
			</p>
			<TextInput
				type={type}
				value={value}
				onChange={(event) => setValue(event.target.value)}
				autoComplete='off'
			>
				{label}
			</TextInput>
			<TextInput
				type='password'
				value={password}
				onChange={(event) => setPassword(event.target.value)}
				autoComplete='current-password'
			>
				{t('settings.account.current')}
			</TextInput>
			{message && (
				<span
					role={message.isError ? 'alert' : 'status'}
					className={message.isError ? 'text-red-500 text-sm' : 'text-sm'}
				>
					{message.text}
				</span>
			)}
			<Button
				type='submit'
				disabled={isSending || !isValid(value.trim()) || password.length === 0}
			>
				{isSending ? '...' : t('settings.account.save')}
			</Button>
		</form>
	);
}
