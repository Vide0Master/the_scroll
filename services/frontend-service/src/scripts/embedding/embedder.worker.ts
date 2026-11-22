import { env, pipeline } from '@huggingface/transformers';
import { MODEL_PATH, type EmbedProgress, type EmbedRequest, type EmbedResponse } from './protocol';
import { spellUnknownChars } from '@the-scroll/embedding';

interface Extractor {
	(
		text: string,
		options: { pooling: 'none'; normalize: boolean },
	): Promise<{ data: Float32Array }>;
	tokenizer: unknown;
}

// What the tokenizer exposes of its internals; read defensively, as it is not public API.
interface TokenizerInternals {
	normalizer?: ((text: string) => string) | null;
	// eslint-disable-next-line @typescript-eslint/naming-convention
	model?: { tokens_to_ids?: Map<string, number> };
}

// The student ships with the app; never look for it on the Hugging Face hub.
env.allowLocalModels = true;
env.allowRemoteModels = false;
env.localModelPath = '/models/';

// onnxruntime-web would fetch its WASM from cdn.jsdelivr.net by default: a third party on the
// critical path (outage, tracking, CSP). Serve the files from our own origin. Vite only rewrites
// `new URL('literal', import.meta.url)`, and the package does not export these files, so the paths
// go through node_modules (npm hoists it to the workspace root).
env.backends.onnx.wasm!.wasmPaths = {
	mjs: new URL(
		'../../../../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.mjs',
		import.meta.url,
	).href,
	wasm: new URL(
		'../../../../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.wasm',
		import.meta.url,
	).href,
};

const scope = self as unknown as {
	onmessage: ((event: MessageEvent<EmbedRequest>) => void) | null;
	postMessage: (message: EmbedResponse) => void;
};

// Not public API of transformers.js; read defensively like the tokenizer internals.
interface RuntimeEnv {
	version?: string;
	backends?: {
		onnx?: {
			versions?: { web?: string };
			wasm?: { numThreads?: number; simd?: boolean; proxy?: boolean };
		};
	};
}

/** Tells the page what the model runs on; the benchmark records it. */
function reportRuntime() {
	const runtimeEnv = env as unknown as RuntimeEnv;
	const wasm = runtimeEnv.backends?.onnx?.wasm;

	scope.postMessage({
		runtime: {
			device: 'wasm',
			dtype: 'q8',
			numThreads: wasm?.numThreads ?? null,
			simd: wasm?.simd ?? null,
			proxy: wasm?.proxy ?? null,
			transformers: runtimeEnv.version ?? null,
			onnxruntime: runtimeEnv.backends?.onnx?.versions?.web ?? null,
			crossOriginIsolated: self.crossOriginIsolated,
		},
	});
}

// Loaded on first use: the weights are large, and most visits never post.
let extractor: Promise<Extractor> | undefined;
let prepare = (text: string) => text;

/** Byte fallback for characters the vocabulary lacks; see `spellUnknownChars`. */
function makePrepare(tokenizer: unknown) {
	// eslint-disable-next-line @typescript-eslint/naming-convention
	const inner = (tokenizer as { _tokenizer?: TokenizerInternals })._tokenizer;
	const vocabulary = inner?.model?.tokens_to_ids;
	const normalize = inner?.normalizer;

	return vocabulary && normalize
		? (text: string) => spellUnknownChars(text, normalize, (piece) => vocabulary.has(piece))
		: (text: string) => text;
}

/**
 * transformers.js caches model files by URL, so a new MODEL_PATH is a new key and the previous
 * model would sit in the browser for good (24 MB each). Once the current one has loaded, drop the others.
 */
async function dropOldModels() {
	try {
		const cache = await caches.open('transformers-cache');
		for (const request of await cache.keys()) {
			const { pathname } = new URL(request.url);

			if (pathname.startsWith('/models/') && !pathname.startsWith(`/models/${MODEL_PATH}/`)) {
				await cache.delete(request);
			}
		}
	} catch {
		// No Cache API (insecure origin) or storage blocked: nothing was cached, nothing to drop.
	}
}

const load = () =>
	(extractor ??= (
		pipeline('feature-extraction', MODEL_PATH, {
			dtype: 'q8',

			progress_callback: ({ status, file, loaded, total }: EmbedProgress['progress']) =>
				scope.postMessage({ progress: { status, file, loaded, total } }),
		}) as unknown as Promise<Extractor>
	).then((loaded) => {
		prepare = makePrepare(loaded.tokenizer);
		reportRuntime();
		void dropOldModels();
		return loaded;
	}));

scope.onmessage = async ({ data }) => {
	try {
		const run = await load();
		// The graph already pools and normalises: its `last_hidden_state` is the finished vector.
		const output = await run(prepare(data.text), { pooling: 'none', normalize: false });
		scope.postMessage({ id: data.id, vector: Array.from(output.data) });
	} catch (error) {
		extractor = undefined;
		scope.postMessage({ id: data.id, error: String(error) });
	}
};
