import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import { useCurrentUser } from '../../providers/AuthContext';
import { api } from '../../scripts/api';

/** The page behind the link mailed to a new address: applies the pending email change once. */
export default function ConfirmEmail() {
	const { t } = useTranslation();
	const [searchParams] = useSearchParams();
	const token = searchParams.get('token') ?? '';
	const { refresh } = useCurrentUser();
	const [state, setState] = useState<'working' | 'done' | 'invalid'>(
		token ? 'working' : 'invalid',
	);
	// The link works once, so a second call (dev double effect) must reuse the first.
	const request = useRef<Promise<unknown> | null>(null);

	useEffect(() => {
		if (!token) {
			return;
		}

		request.current ??= api.auth.confirmEmail({ token });
		request.current.then(
			() => {
				setState('done');
				void refresh();
			},
			() => setState('invalid'),
		);
	}, [token, refresh]);

	return (
		<div className='flex flex-col gap-2 items-center max-w-xs'>
			<p className={state === 'invalid' ? 'text-red-500 text-sm' : 'text-sm'}>
				{t(`auth.email.${state}`)}
			</p>
			{state !== 'working' && <Link to='/'>{t('auth.email.home')}</Link>}
		</div>
	);
}
