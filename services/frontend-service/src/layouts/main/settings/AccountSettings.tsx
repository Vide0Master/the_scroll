import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useForm } from 'react-hook-form';
import { SettingsSection } from '../../../components/layout/SettingsSection';
import { Button } from '../../../elements/Button';
import { FormField } from '../../../elements/FormField';
import { TextInput } from '../../../elements/TextInput';
import { useToast } from '../../../providers/ToastContext';
import { api, getApiError } from '../../../scripts/api';

interface PasswordValues {
	currentPassword: string;
	newPassword: string;
	repeatPassword: string;
}

/** The account itself: for now the password. Changing it ends the account's other sessions. */
export default function AccountSettings() {
	const { t } = useTranslation();
	const { show } = useToast();
	const [submitError, setSubmitError] = useState<string | null>(null);
	const {
		register,
		handleSubmit,
		getValues,
		reset,
		formState: { errors, isSubmitting },
	} = useForm<PasswordValues>({ mode: 'onChange' });

	const onSubmit = async ({ currentPassword, newPassword }: PasswordValues) => {
		setSubmitError(null);

		try {
			await api.auth.changePassword({ currentPassword, newPassword });
			reset();
			show({ kind: 'success', message: t('settings.account.changed') });
		} catch (error) {
			const { code } = getApiError(error);
			setSubmitError(
				code === 'wrongPassword'
					? t('settings.account.wrongPassword')
					: code === 'tooManyAttempts'
						? t('auth.errors.tooManyAttempts')
						: t('auth.errors.network'),
			);
		}
	};

	return (
		<SettingsSection title={t('settings.sections.account')}>
			<form
				onSubmit={handleSubmit(onSubmit)}
				className='flex flex-col gap-2 px-4 py-4 max-w-sm'
			>
				<div className='font-mono text-sm uppercase tracking-wide'>
					{t('settings.account.passwordTitle')}
				</div>
				<p className='text-sm text-muted'>{t('settings.account.passwordHint')}</p>

				<FormField error={errors.currentPassword && t('auth.errors.required')}>
					<TextInput
						type='password'
						{...register('currentPassword', { required: true })}
						autoComplete='current-password'
					>
						{t('settings.account.current')}
					</TextInput>
				</FormField>

				<FormField error={errors.newPassword && t('auth.errors.passwordTooShort')}>
					<TextInput
						type='password'
						{...register('newPassword', {
							required: true,
							minLength: 8,
							deps: ['repeatPassword'],
						})}
						autoComplete='new-password'
					>
						{t('settings.account.new')}
					</TextInput>
				</FormField>

				<FormField error={errors.repeatPassword && t('auth.errors.passwordsMismatch')}>
					<TextInput
						type='password'
						{...register('repeatPassword', {
							required: true,
							validate: (value) => value === getValues('newPassword'),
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
					{isSubmitting ? '...' : t('settings.account.change')}
				</Button>
			</form>
		</SettingsSection>
	);
}
