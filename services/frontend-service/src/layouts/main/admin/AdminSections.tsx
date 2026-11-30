import { useTranslation } from 'react-i18next';
import { AdminReplicas } from '../../../components/admin/AdminReplicas';
import { AdminMessageReports } from '../../../components/admin/AdminMessageReports';
import { AdminMetrics } from '../../../components/admin/AdminMetrics';
import { AdminPosts } from '../../../components/admin/AdminPosts';
import { AdminReports } from '../../../components/admin/AdminReports';
import { AdminUsers } from '../../../components/admin/AdminUsers';
import { AdminViolations } from '../../../components/admin/AdminViolations';
import { SettingsSection } from '../../../components/layout/SettingsSection';

export function AdminUsersPage() {
	const { t } = useTranslation();

	return (
		<SettingsSection
			title={t('admin.tabs.users')}
			backTo='/admin'
		>
			<AdminUsers />
		</SettingsSection>
	);
}

export function AdminBanned() {
	const { t } = useTranslation();

	return (
		<SettingsSection
			title={t('admin.tabs.banned')}
			backTo='/admin'
		>
			<AdminUsers onlyBanned />
		</SettingsSection>
	);
}

export function AdminPostsPage() {
	const { t } = useTranslation();

	return (
		<SettingsSection
			title={t('admin.tabs.posts')}
			backTo='/admin'
		>
			<AdminPosts />
		</SettingsSection>
	);
}

export function AdminViolationsPage() {
	const { t } = useTranslation();

	return (
		<SettingsSection
			title={t('admin.tabs.violations')}
			backTo='/admin'
		>
			<AdminViolations />
		</SettingsSection>
	);
}

export function AdminReportsPage() {
	const { t } = useTranslation();

	return (
		<SettingsSection
			title={t('admin.tabs.reports')}
			backTo='/admin'
		>
			<AdminReports />
		</SettingsSection>
	);
}

export function AdminMetricsPage() {
	const { t } = useTranslation();

	return (
		<SettingsSection
			title={t('admin.tabs.metrics')}
			backTo='/admin'
		>
			<AdminMetrics />
		</SettingsSection>
	);
}

export function AdminReplicasPage() {
	const { t } = useTranslation();

	return (
		<SettingsSection
			title={t('admin.tabs.replicas')}
			backTo='/admin'
		>
			<AdminReplicas />
		</SettingsSection>
	);
}

export function AdminMessageReportsPage() {
	const { t } = useTranslation();

	return (
		<SettingsSection
			title={t('admin.tabs.messages')}
			backTo='/admin'
		>
			<AdminMessageReports />
		</SettingsSection>
	);
}
