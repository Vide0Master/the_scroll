import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { api, getApiError } from '../../scripts/api';
import { Button } from '../../elements/Button';
import { FormField } from '../../elements/FormField';
import { TextInput } from '../../elements/TextInput';

interface ResetValues {
	password: string;
	repeatPassword: string;
}

/** Choose a new password behind the link from the email; every session of the account ends. */
export function ResetForm() {
	const { t } = useTranslation();
	const [searchParams] = useSearchParams();
	const token = searchParams.get('token') ?? '';
	const [state, setState] = useState<'form' | 'done' | 'invalid'>(token ? 'form' : 'invalid');
	const [submitError, setSubmitError] = useState<string | null>(null);
	const {
		register,
		handleSubmit,
		getValues,
		formState: { errors, isSubmitting },
	} = useForm<ResetValues>({ mode: 'onChange' });

	const onSubmit = async ({ password }: ResetValues) => {
		setSubmitError(null);

		try {
			await api.auth.reset({ token, password });
			setState('done');
		} catch (error) {
			const { code } = getApiError(error);

			if (code === 'invalidToken') {
				setState('invalid');
			} else {
				setSubmitError(
					code === 'tooManyAttempts'
						? t('auth.errors.tooManyAttempts')
						: t('auth.errors.network'),
				);
			}
		}
	};

	if (state !== 'form') {
		return (
			<div className='flex flex-col gap-2 items-center max-w-xs'>
				<p className={state === 'done' ? 'text-sm' : 'text-red-500 text-sm'}>
					{t(state === 'done' ? 'auth.reset.done' : 'auth.reset.invalid')}
				</p>
				<Link to={state === 'done' ? '/auth/login' : '/auth/forgot'}>
					{t(state === 'done' ? 'auth.login.tab' : 'auth.reset.askAgain')}
				</Link>
			</div>
		);
	}

	return (
		<form
			onSubmit={handleSubmit(onSubmit)}
			className='flex flex-col gap-2 items-center justify-center max-w-xs'
		>
			<div className='self-start font-mono text-sm uppercase tracking-widest text-muted'>
				{t('auth.reset.tab')}
			</div>

			<FormField error={errors.password && t('auth.errors.passwordTooShort')}>
				<TextInput
					type='password'
					{...register('password', {
						required: true,
						minLength: 8,
						deps: ['repeatPassword'],
					})}
					autoComplete='new-password'
				>
					{t('auth.reset.password')}
				</TextInput>
			</FormField>

			<FormField error={errors.repeatPassword && t('auth.errors.passwordsMismatch')}>
				<TextInput
					type='password'
					{...register('repeatPassword', {
						required: true,
						validate: (value) => value === getValues('password'),
					})}
					autoComplete='new-password'
				>
					{t('auth.register.repeatPassword')}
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
				{isSubmitting ? '...' : t('auth.reset.button')}
			</Button>
		</form>
	);
}
