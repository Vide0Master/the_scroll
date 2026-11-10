/** Cosines of post pairs of the same topic and of different topics (student vectors), to pick the thresholds of the interest profile. */
import { readFileSync } from 'node:fs';
import { createVerifier } from '../../services/vector-service/src/lib/verifier';

const rows = readFileSync('ml/eval/topics.tsv', 'utf8')
	.trim()
	.split('\n')
	.map((l) => l.split('\t'));
const embed = createVerifier('services/frontend-service/public/models/scroll-student-v4');
const vectors: number[][] = [];
for (const [, , text] of rows) vectors.push(await embed(text));
const same: number[] = [];
const other: number[] = [];
for (let a = 0; a < rows.length; a++)
	for (let b = a + 1; b < rows.length; b++) {
		const c = vectors[a].reduce((s, x, i) => s + x * vectors[b][i], 0);
		(rows[a][0] === rows[b][0] ? same : other).push(c);
	}
const q = (xs: number[], p: number) =>
	[...xs].sort((x, y) => x - y)[Math.floor(p * (xs.length - 1))].toFixed(2);
for (const [name, xs] of [
	['same topic', same],
	['other topic', other],
] as const)
	console.log(
		name,
		'p5',
		q(xs, 0.05),
		'p25',
		q(xs, 0.25),
		'median',
		q(xs, 0.5),
		'p75',
		q(xs, 0.75),
		'p95',
		q(xs, 0.95),
		'p99',
		q(xs, 0.99),
	);
