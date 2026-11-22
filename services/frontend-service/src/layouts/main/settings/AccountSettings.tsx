import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';
import { ChangeIdentityForm } from '../../../components/settings/ChangeIdentityForm';
import { Popup } from '../../../components/Popup';
import { SettingsSection } from '../../../components/layout/SettingsSection';
import { Button } from '../../../elements/Button';
import { FormField } from '../../../elements/FormField';
import { TextInput } from '../../../elements/TextInput';
import { useCurrentUser } from '../../../providers/AuthContext';
import { useToast } from '../../../providers/ToastContext';
import { api, getApiError } from '../../../scripts/api';
import { clearProfile } from '../../../scripts/interest/store';

interface PasswordValues {
	currentPassword: string;
	newPassword: string;
	repeatPassword: string;
}

/** The account itself: the password (changing it ends the other sessions) and deleting it. */
export default function AccountSettings() {
	const { t } = useTranslation();
	const { show } = useToast();
	const navigate = useNavigate();
	const { user, refresh } = useCurrentUser();
	const [isDeleteOpen, setIsDeleteOpen] = useState(false);
	const [deletePassword, setDeletePassword] = useState('');
	const [isDeleting, setIsDeleting] = useState(false);
	const [deleteError, setDeleteError] = useState<string | null>(null);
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

	const closeDelete = () => {
		setIsDeleteOpen(false);
		setDeletePassword('');
		setDeleteError(null);
	};

	const confirmDelete = async () => {
		setIsDeleting(true);
		setDeleteError(null);

		try {
			await api.auth.deleteAccount(deletePassword);

			// The profile of interests is this person's and stays on this device only; it goes too.
			if (user) {
				await clearProfile(user.userID);
			}

			await refresh();
			navigate('/', { replace: true });
			show({ kind: 'success', message: t('settings.account.deleted') });
		} catch (error) {
			const { code } = getApiError(error);
			setDeleteError(
				code === 'wrongPassword'
					? t('settings.account.wrongPassword')
					: code === 'tooManyAttempts'
						? t('auth.errors.tooManyAttempts')
						: code === 'deleteFailed'
							? t('settings.account.deleteFailed')
							: t('auth.errors.network'),
			);
		} finally {
			setIsDeleting(false);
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

			<ChangeIdentityForm
				title={t('settings.account.nameTitle')}
				hint={t('settings.account.nameHint')}
				label={t('settings.account.newName')}
				current={user ? `@${user.userName}` : ''}
				isValid={(value) => value.length >= 3 && value.length <= 32}
				submit={async (userName, password) => {
					await api.auth.changeUserName({ userName, password });
					await refresh();
				}}
				doneMessage={t('settings.account.nameChanged')}
			/>

			<ChangeIdentityForm
				title={t('settings.account.emailTitle')}
				hint={t('settings.account.emailHint')}
				label={t('settings.account.newEmail')}
				current={t('settings.account.emailHidden')}
				type='email'
				isValid={(value) => /^\S+@\S+\.\S+$/.test(value)}
				submit={async (email, password) => {
					await api.auth.changeEmail({ email, password });
				}}
				doneMessage={t('settings.account.emailSent')}
			/>

			<div className='flex flex-col gap-2 px-4 py-4 max-w-sm border-t border-line'>
				<div className='font-mono text-sm uppercase tracking-wide text-red-500'>
					{t('settings.account.deleteTitle')}
				</div>
				<p className='text-sm text-muted'>{t('settings.account.deleteHint')}</p>
				<div>
					<Button
						type='button'
						onClick={() => setIsDeleteOpen(true)}
					>
						{t('settings.account.deleteButton')}
					</Button>
				</div>
			</div>

			<Popup
				isOpen={isDeleteOpen}
				onClose={closeDelete}
				title={t('settings.account.deleteTitle')}
				footer={
					<>
						<Button
							type='button'
							onClick={closeDelete}
							disabled={isDeleting}
						>
							{t('common.cancel')}
						</Button>
						<Button
							type='button'
							onClick={() => void confirmDelete()}
							disabled={isDeleting || deletePassword.length === 0}
						>
							{isDeleting ? '...' : t('settings.account.deleteConfirm')}
						</Button>
					</>
				}
			>
				<div className='flex flex-col gap-2'>
					<p className='text-sm'>{t('settings.account.deleteWarning')}</p>
					<TextInput
						type='password'
						value={deletePassword}
						onChange={(event) => setDeletePassword(event.target.value)}
						autoComplete='current-password'
					>
						{t('settings.account.current')}
					</TextInput>
					{deleteError && (
						<span
							role='alert'
							className='text-red-500 text-sm'
						>
							{deleteError}
						</span>
					)}
				</div>
			</Popup>
		</SettingsSection>
	);
}
