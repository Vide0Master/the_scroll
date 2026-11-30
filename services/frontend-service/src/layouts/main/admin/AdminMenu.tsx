import { ChevronRightIcon } from '@heroicons/react/24/outline';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { PageHeader } from '../../../components/layout/PageHeader';
import { useCurrentUser } from '../../../providers/AuthContext';

const ADMIN_SECTIONS = [
	'users',
	'banned',
	'reports',
	'posts',
	'violations',
	'messages',
	'metrics',
] as const;
// Infrastructure figures: the server answers admins only.
const ADMIN_ONLY_SECTIONS = ['replicas'] as const;

export default function AdminMenu() {
	const { t } = useTranslation();
	const { user } = useCurrentUser();
	const sections = user?.roles.includes('ADMIN')
		? [...ADMIN_SECTIONS, ...ADMIN_ONLY_SECTIONS]
		: ADMIN_SECTIONS;

	return (
		<>
			<PageHeader title={t('admin.title')} />
			<nav
				aria-label={t('admin.title')}
				className='flex flex-col divide-y divide-line border-b border-line'
			>
				{sections.map((section) => (
					<Link
						key={section}
						to={section}
						className='flex items-center justify-between px-4 py-4 font-mono text-sm uppercase tracking-wide hover:bg-hover'
					>
						{t(`admin.tabs.${section}`)}
						<ChevronRightIcon
							className='w-5 h-5 text-muted'
							strokeWidth={2.25}
						/>
					</Link>
				))}
			</nav>
		</>
	);
}
