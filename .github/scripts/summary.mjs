// Turns Playwright JSON reports (paths as arguments) into a Markdown summary for the run page.
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import process from 'node:process';

const out = process.env.GITHUB_STEP_SUMMARY;
// eslint-disable-next-line no-control-regex -- ANSI colour codes are escape characters
const ansi = /\u001b\[[0-9;]*m/g;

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

let text = '## Test results\n\n';

for (const path of process.argv.slice(2)) {
	const name = path.replace(/^.*\//, '').replace(/\.json$/, '');

	if (!existsSync(path)) {
		text += `**${name}**: no report (the step did not run or crashed)\n\n`;
		continue;
	}

	const report = JSON.parse(readFileSync(path, 'utf8'));
	const { expected, unexpected, flaky, skipped, duration } = report.stats;
	const icon = unexpected > 0 ? '❌' : '✅';
	text += `### ${icon} ${name}\n\n`;
	text += `| passed | failed | flaky | skipped | time |\n|---|---|---|---|---|\n`;
	text += `| ${expected} | ${unexpected} | ${flaky} | ${skipped} | ${(duration / 1000).toFixed(0)} s |\n\n`;

	const failed = failures(report.suites);
	if (failed.length > 0) {
		text += failed
			.map((f) => `- \`${f.file}\` ${f.title}${f.message ? `: ${f.message}` : ''}`)
			.join('\n');
		text += '\n\n';
	}
}

if (out) appendFileSync(out, text);
else process.stdout.write(text);
