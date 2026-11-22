import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { useCurrentUser } from '../providers/AuthContext';
import { useToast } from '../providers/ToastContext';
import { api } from './api';

/**
 * Ends the session on the server, forgets the user here and leads to the login page. The interest
 * profile stays in this browser (it is per account and never leaves the device).
 */
export function useLogout() {
	const { t } = useTranslation();
	const navigate = useNavigate();
	const { refresh } = useCurrentUser();
	const { show } = useToast();

	return useCallback(async () => {
		try {
			await api.auth.logout();
		} catch {
			// Staying signed in is the safe state; say so instead of pretending it worked.
			show({ kind: 'error', message: t('toast.logoutFailed') });
			return;
		}

		await refresh();
		navigate('/auth/login', { replace: true });
	}, [navigate, refresh, show, t]);
}
