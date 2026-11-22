/** Everything a page can learn about the device. Missing values are null: Safari hides most of them. */
export interface DeviceReport {
	userAgent: string;
	platform: string;
	vendor: string;
	languages: string[];
	timeZone: string;
	hardwareConcurrency: number | null;
	deviceMemoryGB: number | null;
	maxTouchPoints: number;
	standalone: boolean | null;
	screen: {
		width: number;
		height: number;
		availWidth: number;
		availHeight: number;
		colorDepth: number;
		pixelRatio: number;
		viewport: string;
		orientation: string | null;
		hdr: boolean;
		reducedMotion: boolean;
	};
	userAgentData: Record<string, unknown> | null;
	connection: {
		effectiveType?: string;
		downlinkMbps?: number;
		rttMs?: number;
		saveData?: boolean;
	} | null;
	storage: { quotaMB: number; usageMB: number } | null;
	context: {
		secureContext: boolean;
		crossOriginIsolated: boolean;
		protocol: string;
		cacheApi: boolean;
		indexedDb: boolean;
		serviceWorker: boolean;
	};
	wasm: { available: boolean; simd: boolean; sharedMemory: boolean };
	/** Present in the browser, but the model does not use it: it always runs on `wasm` (CPU). */
	webnn: boolean;
	webgpu: {
		available: boolean;
		vendor?: string;
		architecture?: string;
		device?: string;
		description?: string;
		isFallback?: boolean;
		features?: string[];
		limits?: Record<string, number>;
	};
	webgl: {
		vendor: string;
		renderer: string;
		maskedVendor: string;
		maskedRenderer: string;
	} | null;
	/** Smallest step of `performance.now()`: Safari coarsens it, which blurs short timings. */
	timerResolutionMs: number | null;
	heapMB: number | null;
}

const MB = 1048576;
const round = (value: number, digits = 1) => Number(value.toFixed(digits));

// Smallest valid module using a SIMD instruction (the wasm-feature-detect probe).
const SIMD_PROBE = new Uint8Array([
	0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253,
	15, 253, 98, 11,
]);

function timerResolution(): number | null {
	let smallest = Infinity;
	let last = performance.now();

	for (let i = 0; i < 200_000 && smallest > 0.0005; i++) {
		const now = performance.now();
		if (now > last) {
			smallest = Math.min(smallest, now - last);
			last = now;
		}
	}

	return Number.isFinite(smallest) ? Number(smallest.toPrecision(3)) : null;
}

async function gpuReport(): Promise<DeviceReport['webgpu']> {
	const gpu = (navigator as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;

	if (!gpu) {
		return { available: false };
	}

	try {
		const adapter = (await gpu.requestAdapter()) as {
			info?: Record<string, string>;
			isFallbackAdapter?: boolean;
			features?: Iterable<string>;
			limits?: Record<string, number>;
		} | null;

		if (!adapter) {
			return { available: true };
		}

		const wanted = [
			'maxBufferSize',
			'maxStorageBufferBindingSize',
			'maxComputeWorkgroupStorageSize',
			'maxComputeInvocationsPerWorkgroup',
		];

		return {
			available: true,
			vendor: adapter.info?.vendor,
			architecture: adapter.info?.architecture,
			device: adapter.info?.device,
			description: adapter.info?.description,
			isFallback: adapter.isFallbackAdapter,
			features: adapter.features ? [...adapter.features].sort() : undefined,
			limits: adapter.limits
				? Object.fromEntries(wanted.map((name) => [name, adapter.limits![name]]))
				: undefined,
		};
	} catch {
		return { available: true };
	}
}

function webglReport(): DeviceReport['webgl'] {
	try {
		const gl = document.createElement('canvas').getContext('webgl');

		if (!gl) {
			return null;
		}

		const debug = gl.getExtension('WEBGL_debug_renderer_info');

		return {
			vendor: debug ? String(gl.getParameter(debug.UNMASKED_VENDOR_WEBGL)) : '',
			renderer: debug ? String(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)) : '',
			maskedVendor: String(gl.getParameter(gl.VENDOR)),
			maskedRenderer: String(gl.getParameter(gl.RENDERER)),
		};
	} catch {
		return null;
	}
}

async function userAgentData(): Promise<DeviceReport['userAgentData']> {
	const data = (
		navigator as {
			userAgentData?: {
				brands: unknown;
				mobile: boolean;
				platform: string;
				getHighEntropyValues(hints: string[]): Promise<Record<string, unknown>>;
			};
		}
	).userAgentData;

	if (!data) {
		return null;
	}

	try {
		return {
			brands: data.brands,
			mobile: data.mobile,
			platform: data.platform,
			...(await data.getHighEntropyValues([
				'architecture',
				'bitness',
				'model',
				'platformVersion',
				'uaFullVersion',
				'wow64',
			])),
		};
	} catch {
		return { brands: data.brands, mobile: data.mobile, platform: data.platform };
	}
}

export async function collectDevice(): Promise<DeviceReport> {
	const nav = navigator as Navigator & {
		deviceMemory?: number;
		standalone?: boolean;
		connection?: {
			effectiveType?: string;
			downlink?: number;
			rtt?: number;
			saveData?: boolean;
		};
		ml?: unknown;
	};
	const heap = (performance as { memory?: { usedJSHeapSize: number } }).memory;
	const estimate = await nav.storage?.estimate?.().catch(() => null);
	const orientation = screen.orientation?.type ?? null;

	return {
		userAgent: nav.userAgent,
		platform: nav.platform,
		vendor: nav.vendor,
		languages: [...nav.languages],
		timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
		hardwareConcurrency: nav.hardwareConcurrency ?? null,
		deviceMemoryGB: nav.deviceMemory ?? null,
		maxTouchPoints: nav.maxTouchPoints,
		standalone: nav.standalone ?? null,
		screen: {
			width: screen.width,
			height: screen.height,
			availWidth: screen.availWidth,
			availHeight: screen.availHeight,
			colorDepth: screen.colorDepth,
			pixelRatio: window.devicePixelRatio,
			viewport: `${window.innerWidth}x${window.innerHeight}`,
			orientation,
			hdr: matchMedia('(dynamic-range: high)').matches,
			reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
		},
		userAgentData: await userAgentData(),
		connection: nav.connection
			? {
					effectiveType: nav.connection.effectiveType,
					downlinkMbps: nav.connection.downlink,
					rttMs: nav.connection.rtt,
					saveData: nav.connection.saveData,
				}
			: null,
		storage: estimate
			? {
					quotaMB: round((estimate.quota ?? 0) / MB, 0),
					usageMB: round((estimate.usage ?? 0) / MB),
				}
			: null,
		context: {
			secureContext: window.isSecureContext,
			crossOriginIsolated: window.crossOriginIsolated,
			protocol: location.protocol,
			cacheApi: typeof caches !== 'undefined',
			indexedDb: typeof indexedDB !== 'undefined',
			serviceWorker: 'serviceWorker' in navigator,
		},
		wasm: {
			available: typeof WebAssembly !== 'undefined',
			simd: typeof WebAssembly !== 'undefined' && WebAssembly.validate(SIMD_PROBE),
			sharedMemory: typeof SharedArrayBuffer !== 'undefined',
		},
		webnn: nav.ml !== undefined,
		webgpu: await gpuReport(),
		webgl: webglReport(),
		timerResolutionMs: timerResolution(),
		heapMB: heap ? round(heap.usedJSHeapSize / MB) : null,
	};
}
