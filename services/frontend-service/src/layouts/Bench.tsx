import { useEffect, useState } from 'react';
import { Button } from '../elements/Button';
import { TextInput } from '../elements/TextInput';
import {
	clearCheckpoint,
	detectDeclared,
	readCheckpoint,
	formatReport,
	runBench,
	type BenchProgress,
	type BenchReport,
	type Checkpoint,
	type Declared,
} from '../scripts/embedding/bench';
import { readJSON, writeJSON } from '../scripts/storage';

// This diagnostic page is deliberately Russian only (it is read by whoever runs the test), so it
// does not go through i18n like the product UI.
const FIELDS: { key: keyof Declared; label: string }[] = [
	{ key: 'device', label: 'Device model, for example iPhone 15 Pro' },
	{ key: 'os', label: 'System and version, for example iOS 18.2' },
	{ key: 'browser', label: 'Browser and version, for example Safari 18.2' },
	{ key: 'power', label: 'Low power mode? Charging?' },
	{ key: 'notes', label: 'Notes' },
];
const EMPTY: Declared = { device: '', os: '', browser: '', power: '', notes: '' };
const STAGES = { cold: 'Cold start', warm: 'Warm start' } as const;
const PHASES = {
	download: 'download',
	init: 'compile',
	vector: 'first vector',
	latency: 'latency measurement',
} as const;

// Only what the person typed is remembered; what the page worked out is recomputed every visit.
const isEdits = (value: unknown): value is Partial<Declared> =>
	typeof value === 'object' && value !== null;

/** Public page: anyone can run the in-browser model benchmark, no account needed. */
export default function Bench() {
	const [edits, setEdits] = useState<Partial<Declared>>(() =>
		readJSON('bench:edits', {}, isEdits),
	);
	const [auto, setAuto] = useState<Declared>(EMPTY);
	const [candidates, setCandidates] = useState<string[]>([]);
	const [progress, setProgress] = useState<BenchProgress | null>(null);
	const [isRunning, setIsRunning] = useState(false);
	const [report, setReport] = useState<BenchReport | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [copied, setCopied] = useState(false);
	// A run that never finished: the tab was reloaded in the middle of it.
	const [crashCopied, setCrashCopied] = useState(false);
	const [crashed, setCrashed] = useState<Checkpoint | null>(() => {
		const last = readCheckpoint();
		return last && !last.finished ? last : null;
	});

	useEffect(() => {
		void detectDeclared().then(({ values, candidates: fits }) => {
			setAuto(values);
			setCandidates(fits);
		});
	}, []);

	const declared: Declared = { ...EMPTY };
	for (const { key } of FIELDS) {
		declared[key] = edits[key] ?? auto[key];
	}

	const change = (key: keyof Declared, value: string) => {
		const next = { ...edits, [key]: value };
		setEdits(next);
		writeJSON('bench:edits', next);
	};

	const run = async () => {
		setError(null);
		setReport(null);
		setCopied(false);
		setIsRunning(true);

		try {
			setReport(await runBench(declared, setProgress));
		} catch (caught) {
			setError(String(caught));
		} finally {
			setIsRunning(false);
			setProgress(null);
		}
	};

	const text = report ? formatReport(report) : '';
	const crashText = crashed
		? [
				'The previous benchmark run was cut off',
				`started: ${crashed.startedAt}`,
				`user agent: ${navigator.userAgent}`,
				...crashed.trail.map(({ ms, step }) => `+${ms} ms ${step}`),
			].join('\n')
		: '';
	const percent =
		progress && progress.totalMB > 0
			? Math.min(100, (progress.loadedMB / progress.totalMB) * 100)
			: 0;

	return (
		<div className='min-h-screen bg-surface text-main p-4 max-w-3xl mx-auto flex flex-col gap-4'>
			<h1 className='font-mono text-sm uppercase tracking-wide'>Model benchmark</h1>
			<p className='text-sm text-muted'>
				Runs the model in the browser on this device and writes a detailed text report: time
				to download, compile and produce the first vector, latency, whether the vectors
				match reference Chrome (the server checks this), what the model ran on and
				everything the browser reports about the device. Nothing is sent anywhere.
			</p>

			{crashed && (
				<div className='border border-red-500/60 px-3 py-2 text-xs flex flex-col gap-1'>
					<p className='font-mono uppercase text-red-500'>The previous run was cut off</p>
					<p>
						The page reloaded before the test finished. This usually means the system
						closed the tab because it ran out of memory. Last steps:
					</p>
					<ul className='font-mono select-all'>
						{crashed.trail.slice(-8).map(({ ms, step }, index) => (
							<li key={index}>
								+{ms} ms {step}
							</li>
						))}
					</ul>
					<p>Run the benchmark again: these steps will go into the report.</p>
					<div className='flex gap-2'>
						<Button
							onClick={() =>
								void navigator.clipboard
									?.writeText(crashText)
									.then(() => setCrashCopied(true))
							}
						>
							{crashCopied ? 'Copied' : 'Copy steps'}
						</Button>
						<Button
							onClick={() => {
								clearCheckpoint();
								setCrashed(null);
							}}
						>
							Hide
						</Button>
					</div>
				</div>
			)}

			<div className='flex flex-col gap-2'>
				<p className='font-mono text-xs uppercase text-muted'>
					About this device (what could be detected is filled in; fix it if it is wrong)
				</p>
				{FIELDS.map(({ key, label }) => (
					<TextInput
						key={key}
						value={declared[key]}
						onChange={(event) => change(key, event.target.value)}
						placeholder={label}
						aria-label={label}
						disabled={isRunning}
					/>
				))}
				{!declared.device && candidates.length > 0 && (
					<p className='text-xs text-muted'>
						The browser hides the model. By screen size it could be:{' '}
						{candidates.join(' / ')}. Enter yours.
					</p>
				)}
			</div>

			<Button
				onClick={() => void run()}
				disabled={isRunning}
			>
				{isRunning ? 'Running...' : 'Run benchmark'}
			</Button>

			{progress && (
				<div className='flex flex-col gap-1 font-mono text-xs'>
					<span>
						{STAGES[progress.stage]} / {PHASES[progress.phase]}
						{progress.phase === 'download' && progress.totalMB > 0
							? `: ${progress.loadedMB} / ${progress.totalMB} MB`
							: ''}
					</span>
					<div className='h-2 border border-line'>
						<div
							className='h-full bg-accent transition-all'
							style={{ width: `${progress.phase === 'download' ? percent : 100}%` }}
						/>
					</div>
				</div>
			)}

			{error && (
				<div className='text-xs text-red-500 border border-red-500/40 px-3 py-2'>
					{error}
				</div>
			)}

			{report && (
				<>
					<div className='flex items-center gap-2'>
						<Button
							onClick={() =>
								void navigator.clipboard
									?.writeText(text)
									.then(() => setCopied(true))
							}
						>
							{copied ? 'Copied' : 'Copy report'}
						</Button>
						<span className='text-xs text-muted'>Or tap the text to select it.</span>
					</div>
					<pre className='border border-line p-2 text-[11px] leading-snug whitespace-pre-wrap break-all select-all'>
						{text}
					</pre>
				</>
			)}
		</div>
	);
}
