/* global __ENV, __VU, console */
// k6 script: one scenario of the load profile against the gateway, chosen with SCENARIO.
// Started by `k6.ts` (docker run grafana/k6), which seeds the posts and the writers' cookies.
import http from 'k6/http';
import { check, sleep } from 'k6';

const SOAK_MINUTES = Number(__ENV.SOAK_MINUTES || 10);
const step = (target, duration) => ({ target, duration });

// Load: the expected daily peak; Stress: climb until it breaks; Spike: a sudden burst and recovery;
// Soak: constant load for a long time to catch leaks.
const STAGES = {
	load: [step(100, '30s'), step(100, '2m'), step(0, '15s')],
	stress: [
		step(100, '30s'),
		step(200, '30s'),
		step(400, '30s'),
		step(800, '30s'),
		step(1200, '30s'),
		step(0, '15s'),
	],
	spike: [step(20, '30s'), step(800, '10s'), step(800, '1m'), step(20, '10s'), step(20, '1m')],
	soak: [step(100, '30s'), step(100, `${SOAK_MINUTES}m`), step(0, '15s')],
};

export const options = {
	scenarios: {
		[__ENV.SCENARIO]: {
			executor: 'ramping-vus',
			startVUs: 0,
			stages: STAGES[__ENV.SCENARIO],
			gracefulRampDown: '10s',
		},
	},
	// Reported against the targets of the thesis; a crossed threshold fails the run, not aborts it.
	thresholds: { http_req_duration: ['p(95)<800'], http_req_failed: ['rate<0.01'] },
	summaryTrendStats: ['avg', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
};

const BASE = __ENV.BASE_URL;
const pick = (items) => items[Math.floor(Math.random() * items.length)];

export function setup() {
	const feed = http.get(`${BASE}/posts/feed?limit=50`).json();
	return {
		posts: feed.posts.map((p) => ({ id: p.postID, author: p.authorID })),
		writers: JSON.parse(__ENV.COOKIES || '[]'),
	};
}

export default function (data) {
	// The gateway trusts X-Forwarded-For from private networks: one address per virtual user.
	const headers = {
		'x-forwarded-for': `10.${(__VU >> 16) & 255}.${(__VU >> 8) & 255}.${__VU & 255}`,
		'content-type': 'application/json',
	};
	const writer =
		__VU % 5 === 0 && data.writers.length ? data.writers[__VU % data.writers.length] : null;
	if (writer) headers.cookie = writer;
	const post = pick(data.posts);
	const roll = Math.random();
	let res;

	if (writer && roll < 0.1) {
		res = http.post(`${BASE}/posts`, JSON.stringify({ content: `k6 ${__VU} ${Date.now()}` }), {
			headers,
			tags: { route: 'POST /posts' },
		});
	} else if (writer && roll < 0.35) {
		// Fastify refuses an empty body that claims to be JSON.
		res = http.put(`${BASE}/posts/${post.id}/like`, null, {
			headers: { ...headers, 'content-type': 'text/plain' },
			tags: { route: 'PUT /posts/:id/like' },
		});
	} else if (roll < 0.6) {
		res = http.get(`${BASE}/posts/feed?limit=20`, {
			headers,
			tags: { route: 'GET /posts/feed' },
		});
	} else if (roll < 0.75) {
		res = http.get(`${BASE}/posts/user/${post.author}?limit=20`, {
			headers,
			tags: { route: 'GET /posts/user/:id' },
		});
	} else if (roll < 0.85) {
		res = http.get(`${BASE}/posts/search?q=the`, {
			headers,
			tags: { route: 'GET /posts/search' },
		});
	} else if (roll < 0.93) {
		res = http.get(`${BASE}/posts/trending`, {
			headers,
			tags: { route: 'GET /posts/trending' },
		});
	} else {
		res = http.get(`${BASE}/posts/${post.id}`, { headers, tags: { route: 'GET /posts/:id' } });
	}

	// One line per refused call, so the run log shows which routes fail and how.
	if (res.status < 200 || res.status >= 300)
		console.warn(
			`FAIL ${res.status} ${res.request.method} ${res.request.url.replace(/[0-9a-f-]{36}/g, ':id').replace(/\?.*/, '')} ${String(res.body).slice(0, 80)}`,
		);
	check(res, { 'status 2xx': (r) => r.status >= 200 && r.status < 300 });
	sleep(0.5 + Math.random());
}
