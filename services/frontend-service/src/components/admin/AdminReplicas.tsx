import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ServiceReplicas } from '@the-scroll/types';
import { api } from '../../scripts/api';

const REFRESH_MS = 5000;

function uptime(seconds: number): string {
	if (seconds < 3600) {
		return `${Math.floor(seconds / 60)}m`;
	}

	return seconds < 86400 ? `${Math.floor(seconds / 3600)}h` : `${Math.floor(seconds / 86400)}d`;
}

/** Load of every replica of every service, polled; admins only. */
export function AdminReplicas() {
	const { t } = useTranslation();
	const [services, setServices] = useState<ServiceReplicas[] | null>(null);
	const [hasFailed, setHasFailed] = useState(false);

	useEffect(() => {
		let isActive = true;

		const load = () =>
			api.admin
				.replicas()
				.then((data) => {
					if (isActive) {
						setServices(data.services);
						setHasFailed(false);
					}
				})
				.catch(() => {
					if (isActive) {
						setHasFailed(true);
					}
				});

		void load();
		const timer = setInterval(load, REFRESH_MS);

		return () => {
			isActive = false;
			clearInterval(timer);
		};
	}, []);

	if (hasFailed && !services) {
		return <p className='px-4 py-6 text-sm text-muted'>{t('admin.replicas.loadError')}</p>;
	}

	if (!services) {
		return null;
	}

	const r = (key: string) => t(`admin.replicas.${key}`);
	const columns = ['replica', 'uptime', 'inFlight', 'perMinute', 'streams', 'lag', 'memory'];

	return (
		<>
			{services.map((entry) => (
				<section
					key={entry.service}
					className='border-b border-line'
				>
					<h2 className='px-4 py-3 border-b border-line font-mono text-xs uppercase tracking-widest text-muted'>
						{entry.service} · {entry.replicas.length}
					</h2>
					{entry.replicas.length === 0 ? (
						<p className='px-4 py-3 text-sm text-muted'>{r('none')}</p>
					) : (
						<div className='overflow-x-auto'>
							<table className='w-full font-mono text-xs'>
								<thead className='text-muted'>
									<tr>
										{columns.map((column) => (
											<th
												key={column}
												className='px-4 py-2 text-left font-normal whitespace-nowrap'
											>
												{r(column)}
											</th>
										))}
									</tr>
								</thead>
								<tbody>
									{entry.replicas.map((status) => (
										<tr
											key={status.replica}
											className='border-t border-line'
										>
											<td className='px-4 py-2'>{status.replica}</td>
											<td className='px-4 py-2'>
												{uptime(status.uptimeSeconds)}
											</td>
											<td className='px-4 py-2'>{status.inFlight}</td>
											<td className='px-4 py-2'>
												{status.requestsLastMinute}
											</td>
											<td className='px-4 py-2'>{status.sseConnections}</td>
											<td className='px-4 py-2'>{status.eventLoopLagMs}</td>
											<td className='px-4 py-2'>{status.memoryMB}</td>
										</tr>
									))}
								</tbody>
							</table>
						</div>
					)}
					{entry.unreachable.length > 0 && (
						<p className='px-4 py-2 text-sm text-red-500'>
							{t('admin.replicas.unreachable', {
								count: entry.unreachable.length,
								addresses: entry.unreachable.join(', '),
							})}
						</p>
					)}
				</section>
			))}
			<p className='px-4 py-3 text-xs text-muted'>{r('refresh')}</p>
		</>
	);
}
