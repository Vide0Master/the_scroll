/**
 * Renders every `docs/diagrams/*.mmd` to SVG and PNG in `diploma/work/diagrams/`, with the
 * Chromium Playwright already has. Fonts are Liberation Serif (metric twin of Times New Roman),
 * black on white, as the thesis wants.
 *
 *     npm run diagrams
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

const ROOT = path.resolve(import.meta.dirname, '../..');
const SOURCES = path.join(ROOT, 'docs/diagrams');
const OUT = path.join(ROOT, 'diploma/work/diagrams');

mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 2 });
await page.setContent(
	'<html><body style="margin:0;background:#fff"><div id="stage"></div></body></html>',
);
await page.addScriptTag({ path: path.join(ROOT, 'node_modules/mermaid/dist/mermaid.min.js') });
await page.evaluate(() => {
	// `mermaid` is the global the script tag defines.
	(window as unknown as { mermaid: { initialize: (c: unknown) => void } }).mermaid.initialize({
		startOnLoad: false,
		theme: 'neutral',
		fontFamily: '"Liberation Serif", "Times New Roman", serif',
		flowchart: {
			useMaxWidth: false,
			htmlLabels: true,
			curve: 'basis',
			nodeSpacing: 30,
			rankSpacing: 30,
			padding: 8,
			wrappingWidth: 360,
		},
		sequence: {
			useMaxWidth: false,
			wrap: true,
			width: 150,
			messageFontSize: 15,
			noteFontSize: 15,
			actorFontSize: 15,
		},
		er: { useMaxWidth: false },
		securityLevel: 'loose',
	});
});

for (const file of readdirSync(SOURCES).filter((name) => name.endsWith('.mmd'))) {
	const name = file.replace(/\.mmd$/, '');
	const text = readFileSync(path.join(SOURCES, file), 'utf8');
	const svg = await page.evaluate(
		async ([id, source]) => {
			const api = (
				window as unknown as {
					mermaid: { render: (id: string, text: string) => Promise<{ svg: string }> };
				}
			).mermaid;
			const { svg: rendered } = await api.render(`d-${id}`, source);
			document.getElementById('stage')!.innerHTML = rendered;
			return rendered;
		},
		[name, text],
	);

	writeFileSync(path.join(OUT, `${name}.svg`), svg);
	await page
		.locator('#stage svg')
		.first()
		.screenshot({ path: path.join(OUT, `${name}.png`) });
	console.log(`${name}.png`);
}

await browser.close();
