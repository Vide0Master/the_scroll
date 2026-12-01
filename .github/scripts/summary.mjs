// Builds the run-page summary: a checklist of the pipeline stages (from the `needs` of the
// summary job), then Playwright counts per shard and the specs that failed.
//   node summary.mjs <folder with the *.json reports>
import { appendFileSync, existsSync, readdirSync, readFileSync } from 'node:fs';
import process from 'node:process';

const out = process.env.GITHUB_STEP_SUMMARY;
// eslint-disable-next-line no-control-regex -- ANSI colour codes are escape characters
const ansi = /\u001b\[[0-9;]*m/g;
const icons = { success: '✅', failure: '❌', cancelled: '🚫', skipped: '⏭️' };
const stages = {
	lint: 'Lint (ESLint)',
	types: 'Type check (tsc)',
	unit: 'Unit tests',
	api: 'API tests (services, HTTP)',
	e2e: 'E2E tests (browser)',
};

/** Collects every spec that did not pass, with its file and first error line. */
function failures(suites, found = []) {
	for (const suite of suites ?? []) {
		for (const spec of suite.specs ?? []) {
			if (spec.ok) continue;
			const result = spec.tests?.flatMap((t) => t.results)?.find((r) => r.error);
			const message = (result?.error?.message ?? '').replace(ansi, '').split('\n')[0];
			found.push({ title: spec.title, file: spec.file, message });
		}
		failures(suite.suites, found);
	}

	return found;
}

let text = '## Pipeline\n\n| | Stage | Result |\n|---|---|---|\n';
const needs = JSON.parse(process.env.NEEDS ?? '{}');

for (const [id, label] of Object.entries(stages)) {
	const result = needs[id]?.result ?? 'skipped';
	text += `| ${icons[result] ?? '❔'} | ${label} | ${result} |\n`;
}

const dir = process.argv[2];
const files =
	dir && existsSync(dir)
		? readdirSync(dir)
				.filter((f) => f.endsWith('.json'))
				.sort()
		: [];
const total = { expected: 0, unexpected: 0, flaky: 0, skipped: 0 };
let rows = '';
let failed = [];

for (const file of files) {
	const report = JSON.parse(readFileSync(`${dir}/${file}`, 'utf8'));
	const { expected, unexpected, flaky, skipped, duration } = report.stats;
	for (const key of Object.keys(total)) total[key] += report.stats[key];
	rows += `| ${unexpected > 0 ? '❌' : '✅'} | ${file.replace('.json', '')} | ${expected} | ${unexpected} | ${flaky} | ${skipped} | ${(duration / 1000).toFixed(0)} s |\n`;
	failed = failed.concat(failures(report.suites).map((f) => ({ ...f, report: file })));
}

if (rows) {
	text +=
		'\n## Tests\n\n| | Shard | Passed | Failed | Flaky | Skipped | Time |\n|---|---|---|---|---|---|---|\n';
	text += rows;
	text += `| | **Total** | **${total.expected}** | **${total.unexpected}** | **${total.flaky}** | **${total.skipped}** | |\n`;
} else {
	text += '\nNo test reports (the test steps did not run or crashed).\n';
}

if (failed.length > 0) {
	text += '\n## Failed specs\n\n';
	text += failed
		.map(
			(f) =>
				`- \`${f.file}\` ${f.title} (${f.report.replace('.json', '')})${f.message ? `: ${f.message}` : ''}`,
		)
		.join('\n');
	text += '\n';
}

if (out) appendFileSync(out, text);
else process.stdout.write(text);
