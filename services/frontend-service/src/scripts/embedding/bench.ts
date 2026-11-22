import { collectDevice, type DeviceReport } from './benchDevice';
import { identify, type Identified } from './benchIdentify';
import { MODEL_DIMENSIONS, MODEL_ID, type EmbedResponse, type EmbedRuntime } from './protocol';
import { readJSON, removeItem, writeJSON } from '../storage';

/** Vector-service accepts a vector at this cosine to its own recomputation (`τ` of stage F). */
export const PARITY_THRESHOLD = 0.9999;
const ROUNDS = 16;

/**
 * Steps of the run, saved to localStorage as they happen. A tab that the system kills for memory
 * leaves no error behind, so the next visit reads where the previous run stopped.
 */
export interface Checkpoint {
	startedAt: string;
	finished: boolean;
	trail: { ms: number; step: string }[];
}

const CHECKPOINT_KEY = 'bench:checkpoint';
const TRAIL_LENGTH = 60;

const isCheckpointOrNull = (value: unknown): value is Checkpoint | null =>
	value === null ||
	(typeof value === 'object' &&
		typeof (value as Checkpoint).startedAt === 'string' &&
		typeof (value as Checkpoint).finished === 'boolean' &&
		Array.isArray((value as Checkpoint).trail));

/** The saved steps of the last run, or null when there is none. */
export const readCheckpoint = (): Checkpoint | null =>
	readJSON<Checkpoint | null>(CHECKPOINT_KEY, null, isCheckpointOrNull);

export const clearCheckpoint = () => removeItem(CHECKPOINT_KEY);

function startTrail() {
	const started = performance.now();
	const checkpoint: Checkpoint = {
		startedAt: new Date().toISOString(),
		finished: false,
		trail: [],
	};

	const save = () => {
		checkpoint.trail = checkpoint.trail.slice(-TRAIL_LENGTH);
		writeJSON(CHECKPOINT_KEY, checkpoint);
	};

	return {
		mark(step: string) {
			checkpoint.trail.push({ ms: Math.round(performance.now() - started), step });
			save();
		},
		finish() {
			checkpoint.finished = true;
			checkpoint.trail.push({
				ms: Math.round(performance.now() - started),
				step: 'finished',
			});
			save();
		},
	};
}

type Mark = (step: string) => void;

interface Reference {
	text: string;
	vector: number[];
}

/** What the person running the test says about the device; a page cannot learn this itself. */
export interface Declared {
	device: string;
	os: string;
	browser: string;
	power: string;
	notes: string;
}

export interface BenchProgress {
	stage: 'cold' | 'warm';
	/** `download` while files arrive, `init` while they are compiled, `vector` for the first vector. */
	phase: 'download' | 'init' | 'vector' | 'latency';
	loadedMB: number;
	totalMB: number;
}

export interface BenchVisit {
	/** From the first file request to the last file received (0 when everything came from the cache). */
	downloadMs: number | null;
	downloadedMB: number;
	/** From the last file received to `ready`: compiling the WASM and creating the session. */
	initMs: number | null;
	/** `ready` to the first vector. */
	firstVectorMs: number | null;
	/** Everything until the first vector, as a post would wait for it. */
	totalMs: number;
	medianMs: number;
	p95Ms: number;
	maxMs: number;
	samples: number;
	/** Lowest cosine to the vectors a real Chrome made (the server recomputes to match them). */
	parityMin: number;
}

export interface BenchReport {
	at: string;
	modelID: string;
	declared: Declared;
	/** What the page worked out on its own; null fields mean it could not. */
	identified: Identified;
	/** Set when the run before this one never finished (the tab was probably killed). */
	previousRun: Checkpoint | null;
	device: DeviceReport;
	/** What the model ran on, as the worker reported it. */
	runtime: EmbedRuntime['runtime'] | null;
	cold: BenchVisit;
	warm: BenchVisit;
	parityOk: boolean;
}

const percentile = (sorted: number[], p: number) =>
	sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
const round = (value: number, digits = 1) => Number(value.toFixed(digits));
const MB = 1048576;

/** One fresh worker, so the weights are loaded (or read from the cache) from scratch by this call. */
async function visit(
	reference: Reference[],
	stage: BenchProgress['stage'],
	onProgress: (progress: BenchProgress) => void,
	mark: Mark,
): Promise<{ visit: BenchVisit; runtime: EmbedRuntime['runtime'] | null }> {
	mark(`${stage}/creating worker`);
	const worker = new Worker(new URL('./embedder.worker.ts', import.meta.url), { type: 'module' });
	mark(`${stage}/worker created`);
	let lastMarked = '';
	const files = new Map<string, { loaded: number; total: number }>();
	const finished = new Set<string>();
	let phase: BenchProgress['phase'] = 'download';
	let firstRequest: number | null = null;
	let lastDone: number | null = null;
	let readyAt: number | null = null;
	let runtime: EmbedRuntime['runtime'] | null = null;
	let nextID = 0;

	const emit = () => {
		const all = [...files.values()];
		const loadedMB = round(all.reduce((sum, file) => sum + file.loaded, 0) / MB);
		const totalMB = round(all.reduce((sum, file) => sum + file.total, 0) / MB);

		// One mark per phase, and while downloading one per tenth of the files.
		const key = `${phase}${phase === 'download' && totalMB > 0 ? Math.floor((loadedMB / totalMB) * 10) : ''}`;

		if (key !== lastMarked) {
			lastMarked = key;
			mark(`${stage}/${phase}${phase === 'download' ? ` ${loadedMB}/${totalMB} MB` : ''}`);
		}

		onProgress({ stage, phase, loadedMB, totalMB });
	};

	const embed = (text: string) =>
		new Promise<number[]>((resolve, reject) => {
			const id = ++nextID;
			worker.onerror = (event) => {
				mark(`${stage}/worker error: ${event.message || 'unknown'}`);
				reject(new Error(event.message || 'worker error'));
			};
			worker.onmessage = ({ data }: MessageEvent<EmbedResponse>) => {
				if ('runtime' in data) {
					runtime = data.runtime;
				} else if ('progress' in data) {
					const { status, file, loaded, total } = data.progress;
					const now = performance.now();

					if (file && (status === 'initiate' || status === 'download')) {
						firstRequest ??= now;
						files.set(file, files.get(file) ?? { loaded: 0, total: 0 });
					} else if (file && status === 'progress') {
						files.set(file, { loaded: loaded ?? 0, total: total ?? 0 });
					} else if (file && status === 'done') {
						const known = files.get(file);
						files.set(file, { loaded: known?.total ?? 0, total: known?.total ?? 0 });
						lastDone = now;
						finished.add(file);

						if (finished.size === files.size && phase === 'download') {
							phase = 'init';
						}
					} else if (status === 'ready') {
						readyAt = now;
						phase = 'vector';
					}

					emit();
				} else if (data.id === id) {
					if ('vector' in data) {
						resolve(data.vector);
					} else {
						reject(new Error(data.error));
					}
				}
			};
			worker.postMessage({ id, text, kind: 'passage' });
		});

	try {
		const started = performance.now();
		const vectors = [await embed(reference[0].text)];
		const firstVectorAt = performance.now();
		mark(`${stage}/first vector done`);

		phase = 'latency';
		emit();

		for (const { text } of reference.slice(1)) {
			vectors.push(await embed(text));
		}

		const times: number[] = [];
		for (let round = 0; round < ROUNDS; round++) {
			if (round % 4 === 0) {
				mark(`${stage}/latency round ${round}/${ROUNDS}`);
			}

			for (const { text } of reference) {
				const from = performance.now();
				await embed(text);
				times.push(performance.now() - from);
			}
		}

		const cosines = vectors.map((vector, i) =>
			vector.reduce((sum, value, j) => sum + value * reference[i].vector[j], 0),
		);
		const sorted = [...times].sort((a, b) => a - b);
		const all = [...files.values()];
		const fetchedEnd = lastDone ?? readyAt;
		const ms = (from: number | null, to: number | null) =>
			from !== null && to !== null ? Math.round(to - from) : null;

		return {
			visit: {
				downloadMs: ms(firstRequest, lastDone),
				downloadedMB: round(all.reduce((sum, file) => sum + file.loaded, 0) / MB),
				initMs: ms(fetchedEnd, readyAt),
				firstVectorMs: ms(readyAt, firstVectorAt),
				totalMs: Math.round(firstVectorAt - started),
				medianMs: round(percentile(sorted, 0.5)),
				p95Ms: round(percentile(sorted, 0.95)),
				maxMs: round(sorted[sorted.length - 1]),
				samples: sorted.length,
				parityMin: round(Math.min(...cosines), 6),
			},
			runtime,
		};
	} finally {
		worker.terminate();
		mark(`${stage}/worker terminated`);
	}
}

/**
 * Times the app's own embedder Worker: a cold start (cache emptied first, so the files are
 * downloaded), a warm start (from the cache), steady latency and parity with real-Chrome vectors,
 * plus everything the page can tell about the device. Nothing is sent anywhere.
 */
export async function runBench(
	declared: Declared,
	onProgress: (progress: BenchProgress) => void,
): Promise<BenchReport> {
	const previous = readCheckpoint();
	const trail = startTrail();
	trail.mark('start');
	const reference = (await (await fetch('/bench-reference.json')).json()) as Reference[];
	trail.mark('reference loaded');

	if (reference.some(({ vector }) => vector.length !== MODEL_DIMENSIONS)) {
		throw new Error('reference vectors do not fit the model');
	}

	const device = await collectDevice();
	trail.mark('device collected');

	if (device.context.cacheApi) {
		await caches.delete('transformers-cache');
		trail.mark('cache emptied');
	}

	const cold = await visit(reference, 'cold', onProgress, trail.mark);
	const warm = await visit(reference, 'warm', onProgress, trail.mark);
	trail.finish();

	return {
		at: new Date().toISOString(),
		modelID: MODEL_ID,
		declared,
		identified: identify(device),
		previousRun: previous && !previous.finished ? previous : null,
		device: { ...device, heapMB: (await collectDevice()).heapMB },
		runtime: cold.runtime ?? warm.runtime,
		cold: cold.visit,
		warm: warm.visit,
		parityOk: Math.min(cold.visit.parityMin, warm.visit.parityMin) >= PARITY_THRESHOLD,
	};
}

/* eslint-disable @typescript-eslint/naming-convention */
const SOURCES = {
	'userAgentData.model': 'userAgentData.model',
	'android-user-agent': 'user agent, токен модели Android',
	'screen-size': 'размер экрана, браузер скрывает модель',
	'webgl-renderer': 'имя видеокарты WebGL',
} as const;

const OS_NOTES = {
	'ios-version-frozen': 'Safari 26 и новее замораживает версию на 18.6',
	'ipados-version-hidden': 'версия скрыта: user agent говорит macOS 10.15.7',
	'windows-10-or-11': '10 и 11 неотличимы без userAgentData',
	'macos-version-hidden': 'версия скрыта: user agent у любого Mac говорит 10.15.7',
} as const;
/* eslint-enable @typescript-eslint/naming-convention */

const orDash = (value: unknown) =>
	value === null || value === undefined || value === '' ? '-' : String(value);
const yesNo = (value: boolean | null | undefined) =>
	value === null || value === undefined ? '-' : value ? 'да' : 'нет';

function visitLines(name: string, v: BenchVisit, fromCache: boolean): string[] {
	return [
		name,
		fromCache
			? `  чтение из кеша:        ${orDash(v.downloadMs)} мс, ${v.downloadedMB} МБ`
			: `  скачивание:            ${orDash(v.downloadMs)} мс, ${v.downloadedMB} МБ${v.downloadMs ? ` (${round(v.downloadedMB / (v.downloadMs / 1000))} МБ/с)` : ''}`,
		`  инициализация (компиляция): ${orDash(v.initMs)} мс`,
		`  первый вектор:         ${orDash(v.firstVectorMs)} мс`,
		`  всего до вектора:      ${v.totalMs} мс`,
		`  задержка:              медиана ${v.medianMs} мс, p95 ${v.p95Ms} мс, максимум ${v.maxMs} мс (${v.samples} замеров)`,
		`  совпадение (мин. косинус): ${v.parityMin}`,
	];
}

/** The report as plain text for a person to read, paste into notes or hand to an analysis. */
export function formatReport(report: BenchReport): string {
	const { device, runtime, declared, identified } = report;
	const gpu = device.webgpu;
	const gl = device.webgl;
	const ran = runtime
		? `${runtime.device.toUpperCase()} (процессор, ONNX Runtime Web${runtime.onnxruntime ? ` ${runtime.onnxruntime}` : ''}, ${runtime.dtype}), ` +
			`SIMD: ${yesNo(runtime.simd ?? device.wasm.simd)}, потоков: ${orDash(runtime.numThreads)} ` +
			`(${runtime.crossOriginIsolated ? 'страница изолирована, потоки доступны' : 'страница не изолирована: один поток'}), вынос в отдельный воркер ORT: ${yesNo(runtime.proxy)}`
		: 'неизвестно (воркер не сообщил)';
	const source = identified.modelSource ? SOURCES[identified.modelSource] : '';
	const modelLine = identified.model
		? `${identified.model} [источник: ${source}]`
		: identified.modelCandidates.length > 0
			? `НЕ получено автоматически; по размеру экрана подходят: ${identified.modelCandidates.join(' / ')} [источник: ${source}]`
			: 'НЕ получено автоматически (браузер не отдаёт модель)';

	return [
		`БЕНЧМАРК МОДЕЛИ THE SCROLL  ${report.at}`,
		`модель: ${report.modelID} (transformers.js ${orDash(runtime?.transformers)})`,
		`вердикт: ${report.parityOk ? `векторы совпадают с эталоном (косинус >= ${PARITY_THRESHOLD})` : `векторы ОТЛИЧАЮТСЯ от эталона (косинус < ${PARITY_THRESHOLD}): сервер отклонил бы это устройство`}`,
		'',
		'НА ЧЁМ ЗАПУСКАЛАСЬ МОДЕЛЬ',
		`  ${ran}`,
		'  Всегда на процессоре через WebAssembly. Страница не может обратиться к Neural Engine/NPU,',
		'  а модель не запрашивает ни WebGPU, ни WebNN: ниже они указаны только как то, что умеет устройство.',
		'',
		'ОПРЕДЕЛЕНО АВТОМАТИЧЕСКИ (насколько получилось по данным, доступным странице)',
		`  модель устройства: ${modelLine}`,
		`  система: ${identified.os ?? 'НЕ получено автоматически'}${identified.osNote ? ` (${OS_NOTES[identified.osNote]})` : ''}`,
		`  браузер: ${identified.browser ?? 'НЕ получено автоматически'}${identified.engine ? `, движок: ${identified.engine} (единственный движок, разрешённый на iOS и iPadOS)` : ''}`,
		'',
		'УКАЗАНО ВРУЧНУЮ (пустое значение значит «не заполнено»)',
		`  устройство: ${orDash(declared.device)}`,
		`  система: ${orDash(declared.os)}`,
		`  браузер: ${orDash(declared.browser)}`,
		`  режим энергосбережения / зарядка: ${orDash(declared.power)}`,
		`  заметки: ${orDash(declared.notes)}`,
		'',
		...(report.previousRun
			? [
					'ПРЕДЫДУЩИЙ ЗАПУСК ОБОРВАЛСЯ (страница перезагрузилась до конца теста, обычно вкладку закрывает система из-за памяти)',
					`  начат: ${report.previousRun.startedAt}`,
					...report.previousRun.trail
						.slice(-12)
						.map(({ ms, step }) => `  +${ms} мс  ${step}`),
					'',
				]
			: []),
		...visitLines('ХОЛОДНЫЙ СТАРТ (кеш очищен, файлы скачиваются)', report.cold, false),
		'',
		...visitLines('ТЁПЛЫЙ СТАРТ (файлы из кеша)', report.warm, true),
		'',
		'УСТРОЙСТВО (что видит страница; «-» значит, браузер это скрывает)',
		`  user agent: ${device.userAgent}`,
		`  платформа: ${orDash(device.platform)}, производитель: ${orDash(device.vendor)}, точек касания: ${device.maxTouchPoints}`,
		`  ядра (логические): ${orDash(device.hardwareConcurrency)}, память (ГБ, округляет браузер): ${orDash(device.deviceMemoryGB)}`,
		`  userAgentData: ${device.userAgentData ? JSON.stringify(device.userAgentData) : '-'}`,
		`  экран: ${device.screen.width}x${device.screen.height} (доступно ${device.screen.availWidth}x${device.screen.availHeight}), окно ${device.screen.viewport}, ` +
			`плотность пикселей ${device.screen.pixelRatio}, ${device.screen.colorDepth} бит, ${orDash(device.screen.orientation)}, HDR: ${yesNo(device.screen.hdr)}`,
		`  видеокарта (WebGL, реальное имя): ${gl ? `${orDash(gl.vendor)} / ${orDash(gl.renderer)}` : '-'}`,
		`  видеокарта (WebGL, замаскированное имя): ${gl ? `${gl.maskedVendor} / ${gl.maskedRenderer}` : '-'}`,
		`  WebGPU: ${gpu.available ? `${orDash(gpu.vendor)} / ${orDash(gpu.architecture)} / ${orDash(gpu.device)} / ${orDash(gpu.description)}${gpu.isFallback ? ' (программный адаптер)' : ''}` : 'недоступен'}`,
		`  лимиты WebGPU: ${gpu.limits ? JSON.stringify(gpu.limits) : '-'}`,
		`  WebNN есть: ${yesNo(device.webnn)}`,
		`  WebAssembly: SIMD ${yesNo(device.wasm.simd)}, общая память ${yesNo(device.wasm.sharedMemory)}`,
		`  разрешение таймера: ${orDash(device.timerResolutionMs)} мс (точнее этого замеры не бывают)`,
		`  хранилище: ${device.storage ? `занято ${device.storage.usageMB} МБ из квоты ${device.storage.quotaMB} МБ` : '-'}`,
		`  куча JS: ${orDash(device.heapMB)} МБ`,
		`  сеть: ${device.connection ? JSON.stringify(device.connection) : '-'}`,
		`  страница: ${device.context.protocol}, безопасный контекст: ${yesNo(device.context.secureContext)}, изоляция (COOP/COEP): ${yesNo(device.context.crossOriginIsolated)}, ` +
			`Cache API: ${yesNo(device.context.cacheApi)}, IndexedDB: ${yesNo(device.context.indexedDb)}, service worker: ${yesNo(device.context.serviceWorker)}`,
		`  языки: ${device.languages.join(', ')}, часовой пояс: ${device.timeZone}`,
		'',
		'ПОЛНЫЙ ОТЧЁТ (JSON)',
		JSON.stringify(report, null, 2),
	].join('\n');
}

/** What the page can fill in by itself for the "about this device" fields, and models that fit the screen. */
export async function detectDeclared(): Promise<{ values: Declared; candidates: string[] }> {
	const identified = identify(await collectDevice());

	return {
		values: {
			device: identified.model ?? '',
			os: identified.os ?? '',
			browser: identified.browser ?? '',
			power: '',
			notes: '',
		},
		candidates: identified.modelCandidates,
	};
}
