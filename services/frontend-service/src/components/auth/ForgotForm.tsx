import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useForm } from 'react-hook-form';
import { api, getApiError } from '../../scripts/api';
import { Button } from '../../elements/Button';
import { FormField } from '../../elements/FormField';
import { TextInput } from '../../elements/TextInput';

interface ForgotValues {
	email: string;
}

/** Asks for a reset link; the answer is the same whether or not the address has an account. */
export function ForgotForm() {
	const { t } = useTranslation();
	const [isSent, setIsSent] = useState(false);
	const [submitError, setSubmitError] = useState<string | null>(null);
	const {
		register,
		handleSubmit,
		formState: { errors, isSubmitting },
	} = useForm<ForgotValues>({ mode: 'onChange' });

	const onSubmit = async ({ email }: ForgotValues) => {
		setSubmitError(null);

		try {
			await api.auth.forgot(email);
			setIsSent(true);
		} catch (error) {
			setSubmitError(
				getApiError(error).code === 'tooManyAttempts'
					? t('auth.errors.tooManyAttempts')
					: t('auth.errors.network'),
			);
		}
	};

	if (isSent) {
		return (
			<div className='flex flex-col gap-2 max-w-xs'>
				<div className='font-mono text-sm uppercase tracking-widest text-muted'>
					{t('auth.forgot.tab')}
				</div>
				<p className='text-sm'>{t('auth.forgot.sent')}</p>
				<p className='text-sm text-muted'>{t('auth.checkEmail.spamHint')}</p>
			</div>
		);
	}

	return (
		<form
			onSubmit={handleSubmit(onSubmit)}
			className='flex flex-col gap-2 items-center justify-center max-w-xs'
		>
			<div className='self-start font-mono text-sm uppercase tracking-widest text-muted'>
				{t('auth.forgot.tab')}
			</div>
			<p className='text-sm text-muted self-start'>{t('auth.forgot.hint')}</p>

			<FormField error={errors.email && t('auth.errors.emailMalformed')}>
				<TextInput
					type='email'
					{...register('email', { required: true, pattern: /^\S+@\S+\.\S+$/ })}
					autoComplete='email'
				>
					{t('auth.register.email')}
				</TextInput>
			</FormField>

			{submitError && (
				<span
					role='alert'
					className='text-red-500 text-sm'
				>
					{submitError}
				</span>
			)}

			<Button
				disabled={isSubmitting}
				type='submit'
			>
				{isSubmitting ? '...' : t('auth.forgot.button')}
			</Button>
		</form>
	);
}
