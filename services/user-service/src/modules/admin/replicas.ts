import { lookup } from 'node:dns/promises';
import type { ReplicaStatus, ServiceReplicas } from '@the-scroll/types';
import { INTERNAL_TOKEN_HEADER } from '@the-scroll/backend-core';
import { config } from '../../config/env';

const TIMEOUT_MS = 2000;

/** Every address behind a name: Docker DNS lists one per replica, so no Docker socket is needed. */
async function addressesOf(host: string): Promise<string[]> {
	const found = await lookup(host, { all: true, family: 4 });
	return [...new Set(found.map((entry) => entry.address))];
}

async function readStatus(address: string, port: string): Promise<ReplicaStatus | null> {
	try {
		const response = await fetch(`http://${address}:${port}/internal/status`, {
			headers: { [INTERNAL_TOKEN_HEADER]: config.internalApiToken ?? '' },
			signal: AbortSignal.timeout(TIMEOUT_MS),
		});

		return response.ok ? ((await response.json()) as ReplicaStatus) : null;
	} catch {
		return null;
	}
}

/** Asks every replica of every configured service for its own status. */
export async function collectReplicas(): Promise<ServiceReplicas[]> {
	return Promise.all(
		config.statusTargets.map(async ({ name, url }): Promise<ServiceReplicas> => {
			const target = new URL(url);
			const addresses = await addressesOf(target.hostname).catch(() => []);
			const answers = await Promise.all(addresses.map((a) => readStatus(a, target.port)));

			return {
				service: name,
				replicas: answers
					.filter((status): status is ReplicaStatus => status !== null)
					.sort((a, b) => a.replica.localeCompare(b.replica)),
				unreachable: addresses.filter((_, i) => answers[i] === null),
			};
		}),
	);
}
