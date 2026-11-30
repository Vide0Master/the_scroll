import path from 'node:path';
import dotenv from 'dotenv';
import { expand } from 'dotenv-expand';
import { defineConfig, devices } from '@playwright/test';

const root = path.resolve(import.meta.dirname, '..');

// Loaded here (not only by `dotenv-cli`) so the VS Code Playwright extension works without npm.
expand(dotenv.config({ path: path.join(root, '.env'), quiet: true }));

const baseURL = `http://localhost:${process.env.PORT_FRONTEND ?? '3020'}`;
// `npm run test:unit` needs no database or services.
const skipStack = process.env.PW_SKIP_STACK === '1';

const browserUse = {
	...devices['Desktop Chrome'],
	// Reuses the Chromium build the Playwright MCP already installed.
	channel: 'chromium',
	locale: 'en-US',
};

/**
 * The parts of the product that can be tested on their own. The last two touch shared global
 * state (Redis keys, the uploads folder), so run them alone rather than alongside other areas.
 */
const areas = [
	{ name: 'health', files: 'api/health.spec.ts' },
	{ name: 'events', files: 'api/events.spec.ts' },
	{ name: 'replicas', files: 'api/replicas.spec.ts' },
	{ name: 'jobs', files: 'api/jobs.spec.ts' },
	{ name: 'mail', files: 'api/mail.spec.ts' },
	{
		name: 'auth',
		files: [
			'api/auth.spec.ts',
			'e2e/auth.spec.ts',
			'api/password.spec.ts',
			'api/identity.spec.ts',
			'e2e/password.spec.ts',
			'e2e/identity.spec.ts',
			'api/account-delete.spec.ts',
			'e2e/account-delete.spec.ts',
		],
	},
	{ name: 'navigation', files: 'e2e/navigation.spec.ts' },
	{ name: 'users', files: ['api/users.spec.ts', 'e2e/profile.spec.ts'] },
	{
		name: 'messages',
		files: ['api/messages.spec.ts', 'api/messages-tools.spec.ts', 'e2e/messages.spec.ts'],
	},
	{ name: 'bookmarks', files: ['api/bookmarks.spec.ts', 'e2e/bookmarks.spec.ts'] },
	{ name: 'reposts', files: ['api/reposts.spec.ts', 'e2e/reposts.spec.ts'] },
	{ name: 'popularity', files: ['api/popularity.spec.ts', 'e2e/popularity.spec.ts'] },
	{ name: 'search', files: ['api/search.spec.ts', 'e2e/search.spec.ts'] },
	{ name: 'qol', files: 'e2e/qol.spec.ts' },
	{
		name: 'notifications',
		files: [
			'api/follows.spec.ts',
			'api/notifications.spec.ts',
			'api/like-notifications.spec.ts',
			'e2e/notifications.spec.ts',
		],
	},
	{
		name: 'moderation',
		files: [
			'api/moderation.spec.ts',
			'e2e/moderation.spec.ts',
			'api/reports.spec.ts',
			'e2e/reports.spec.ts',
			'e2e/violations.spec.ts',
		],
	},
	{ name: 'roles', files: ['api/roles.spec.ts', 'e2e/roles.spec.ts'] },
	{ name: 'blocks', files: ['api/blocks.spec.ts', 'e2e/blocks.spec.ts'] },
	{ name: 'profile-editor', files: ['api/profile.spec.ts', 'e2e/profile-editor.spec.ts'] },
	{ name: 'settings', files: ['api/settings.spec.ts', 'e2e/settings.spec.ts'] },
	{
		name: 'posts',
		files: [
			'api/posts.spec.ts',
			'api/post-delete.spec.ts',
			'api/pagination.spec.ts',
			'e2e/posts.spec.ts',
			'e2e/infinite-scroll.spec.ts',
		],
	},
	{ name: 'replies', files: ['api/replies.spec.ts', 'e2e/replies.spec.ts'] },
	{ name: 'entities', files: ['api/entities.spec.ts', 'e2e/entities.spec.ts'] },
	{ name: 'media', files: 'api/media.spec.ts' },
	{
		name: 'vectors',
		files: [
			'api/vectors.spec.ts',
			'api/post-semantics.spec.ts',
			'api/vector-integrity.spec.ts',
			'api/vector-enforce.spec.ts',
			'api/penalties.spec.ts',
			'e2e/embedding.spec.ts',
			'e2e/for-you.spec.ts',
			'api/limits.spec.ts',
		],
	},
	{ name: 'cache', files: 'api/cache.spec.ts' },
	{ name: 'media-lifecycle', files: 'api/media-lifecycle.spec.ts' },
];

export default defineConfig({
	testDir: '.',
	outputDir: './.results',
	reporter: [
		['list'],
		['html', { outputFolder: './.report', open: 'never' }],
		// Only when asked for (CI): without an output name the json reporter prints to stdout.
		...(process.env.PLAYWRIGHT_JSON_OUTPUT_NAME ? [['json'] as ['json']] : []),
	],
	// Tests share one dev database and one Redis cache, so they run one at a time.
	workers: 1,
	fullyParallel: false,
	forbidOnly: Boolean(process.env.CI),
	// The dev server compiles on first use and the feed may load the model: a cold page needs more than the defaults (30 s / 5 s).
	// One retry: on a busy host Chrome now and then aborts a page's requests with ERR_NETWORK_CHANGED
	// (docker bridges coming and going), which leaves a blank page no assertion can wait out.
	retries: 1,
	timeout: 60_000,
	expect: { timeout: 15_000 },
	use: {
		baseURL,
		trace: 'retain-on-failure',
		screenshot: 'only-on-failure',
	},
	webServer: skipStack
		? undefined
		: {
				// Direct binary, no `npx` layer: the shutdown signal must reach turbo itself.
				command: './node_modules/.bin/turbo run dev',
				cwd: root,
				// These specs index hand-made vectors (unit axes), which enforce would reject.
				// Shadow still reports verdicts, which is what api/vector-integrity.spec.ts reads.
				env: { VECTOR_VERIFY: 'shadow', AUTH_IP_ATTEMPTS: '100000', PENALTY_CACHE_MS: '0' },
				url: baseURL,
				// Use the stack from `npm run dev` when it is already up.
				reuseExistingServer: true,
				timeout: 120_000,
				// Playwright kills the server with SIGKILL by default, and turbo then cannot stop
				// its per-service process groups: they keep running and hold the ports. SIGTERM
				// lets turbo shut every service down.
				gracefulShutdown: { signal: 'SIGTERM', timeout: 15_000 },
			},
	projects: [
		{ name: 'unit', testMatch: 'unit/**/*.test.ts' },
		{ name: 'stack', testMatch: 'setup/stack.setup.ts' },
		// One project per part of the product, each holding its API and browser tests, so the
		// VS Code plugin (and `npm run test:<area>`) can run just that part. Every one only needs
		// the readiness check; the accounts and posts a test wants are created by its fixtures.
		...areas.map(({ name, files }) => ({
			name,
			testMatch: files,
			dependencies: ['stack'],
			use: browserUse,
		})),
		// Manual poking around; only defined with PW_PLAYGROUND=1 (`npm run play:<area>`).
		...(process.env.PW_PLAYGROUND === '1'
			? [
					{
						name: 'playground',
						testMatch: 'playground/**/*.play.ts',
						dependencies: ['stack'],
						use: { ...browserUse, headless: false },
					},
				]
			: []),
	],
});
