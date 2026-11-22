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
	{ key: 'device', label: 'Модель устройства, например iPhone 15 Pro' },
	{ key: 'os', label: 'Система и версия, например iOS 18.2' },
	{ key: 'browser', label: 'Браузер и версия, например Safari 18.2' },
	{ key: 'power', label: 'Режим энергосбережения? Заряжается?' },
	{ key: 'notes', label: 'Заметки' },
];
const EMPTY: Declared = { device: '', os: '', browser: '', power: '', notes: '' };
const STAGES = { cold: 'Холодный старт', warm: 'Тёплый старт' } as const;
const PHASES = {
	download: 'скачивание',
	init: 'компиляция',
	vector: 'первый вектор',
	latency: 'измерение задержки',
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
				'Прошлый запуск бенчмарка оборвался',
				`начат: ${crashed.startedAt}`,
				`user agent: ${navigator.userAgent}`,
				...crashed.trail.map(({ ms, step }) => `+${ms} мс ${step}`),
			].join('\n')
		: '';
	const percent =
		progress && progress.totalMB > 0
			? Math.min(100, (progress.loadedMB / progress.totalMB) * 100)
			: 0;

	return (
		<div className='min-h-screen bg-surface text-main p-4 max-w-3xl mx-auto flex flex-col gap-4'>
			<h1 className='font-mono text-sm uppercase tracking-wide'>Бенчмарк модели</h1>
			<p className='text-sm text-muted'>
				Запускает модель в браузере на этом устройстве и пишет подробный текстовый отчёт:
				время скачивания, компиляции и первого вектора, задержку, совпадают ли векторы с
				эталонным Chrome (это проверяет сервер), на чём работала модель и всё, что браузер
				сообщает об устройстве. Ничего никуда не отправляется.
			</p>

			{crashed && (
				<div className='border border-red-500/60 px-3 py-2 text-xs flex flex-col gap-1'>
					<p className='font-mono uppercase text-red-500'>Прошлый запуск оборвался</p>
					<p>
						Страница перезагрузилась, не дойдя до конца теста. Обычно это значит, что
						система закрыла вкладку из-за нехватки памяти. Последние шаги:
					</p>
					<ul className='font-mono select-all'>
						{crashed.trail.slice(-8).map(({ ms, step }, index) => (
							<li key={index}>
								+{ms} мс {step}
							</li>
						))}
					</ul>
					<p>Запусти бенчмарк снова: эти шаги попадут в отчёт.</p>
					<div className='flex gap-2'>
						<Button
							onClick={() =>
								void navigator.clipboard
									?.writeText(crashText)
									.then(() => setCrashCopied(true))
							}
						>
							{crashCopied ? 'Скопировано' : 'Копировать шаги'}
						</Button>
						<Button
							onClick={() => {
								clearCheckpoint();
								setCrashed(null);
							}}
						>
							Скрыть
						</Button>
					</div>
				</div>
			)}

			<div className='flex flex-col gap-2'>
				<p className='font-mono text-xs uppercase text-muted'>
					Об этом устройстве (то, что удалось определить, подставлено само, исправь при
					ошибке)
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
						Браузер скрывает модель. По размеру экрана подходят:{' '}
						{candidates.join(' / ')}. Впиши свою.
					</p>
				)}
			</div>

			<Button
				onClick={() => void run()}
				disabled={isRunning}
			>
				{isRunning ? 'Выполняется...' : 'Запустить бенчмарк'}
			</Button>

			{progress && (
				<div className='flex flex-col gap-1 font-mono text-xs'>
					<span>
						{STAGES[progress.stage]} / {PHASES[progress.phase]}
						{progress.phase === 'download' && progress.totalMB > 0
							? `: ${progress.loadedMB} / ${progress.totalMB} МБ`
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
							{copied ? 'Скопировано' : 'Копировать отчёт'}
						</Button>
						<span className='text-xs text-muted'>
							Или коснись текста, чтобы выделить его.
						</span>
					</div>
					<pre className='border border-line p-2 text-[11px] leading-snug whitespace-pre-wrap break-all select-all'>
						{text}
					</pre>
				</>
			)}
		</div>
	);
}
