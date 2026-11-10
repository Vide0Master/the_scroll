import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Tokenizer } from '@huggingface/tokenizers';
import * as ort from 'onnxruntime-web/wasm';
import { spellUnknownChars } from '@the-scroll/embedding';

const MAX_TOKENS = 128;

/**
 * The student, run the way the browser runs it: the same tokenizer files, the same byte-fallback
 * step and the same WASM backend of onnxruntime. The numbers then match the client's to about
 * 1e-6 (the native backend differs by up to 6e-3, which is why it is not used here).
 * Loaded on first use (the weights are 24 MB); a failed load is retried on the next call.
 */
export function createVerifier(modelDir: string) {
	let loaded: Promise<{ tokenizer: Tokenizer; session: ort.InferenceSession }> | undefined;

	const load = () =>
		(loaded ??= (async () => {
			const read = async (file: string) =>
				JSON.parse(await readFile(join(modelDir, file), 'utf8'));
			const tokenizer = new Tokenizer(
				await read('tokenizer.json'),
				await read('tokenizer_config.json'),
			);
			// Same single thread as a browser without cross-origin isolation.
			ort.env.wasm.numThreads = 1;
			ort.env.wasm.wasmPaths = {
				mjs: new URL(
					'ort-wasm-simd-threaded.asyncify.mjs',
					import.meta.resolve('onnxruntime-web/wasm'),
				).href,
				wasm: new URL(
					'ort-wasm-simd-threaded.asyncify.wasm',
					import.meta.resolve('onnxruntime-web/wasm'),
				).href,
			};
			const session = await ort.InferenceSession.create(
				await readFile(join(modelDir, 'onnx/model_quantized.onnx')),
				{
					executionProviders: ['wasm'],
				},
			);

			return { tokenizer, session };
		})().catch((error) => {
			loaded = undefined;
			throw error;
		}));

	return async function embed(text: string): Promise<number[]> {
		const { tokenizer, session } = await load();

		// eslint-disable-next-line @typescript-eslint/naming-convention
		type Inner = { model: { tokens_to_ids: Map<string, number> } };
		const vocabulary = (tokenizer as unknown as Inner).model.tokens_to_ids;
		const normalize = (tokenizer as unknown as { normalizer: (text: string) => string })
			.normalizer;
		const spelled = spellUnknownChars(text, normalize, (piece) => vocabulary.has(piece));
		const ids = tokenizer
			// eslint-disable-next-line @typescript-eslint/naming-convention
			.encode(spelled, { add_special_tokens: false })
			.ids.slice(0, MAX_TOKENS);
		const output = await session.run({
			// eslint-disable-next-line @typescript-eslint/naming-convention
			input_ids: new ort.Tensor('int64', BigInt64Array.from(ids.map(BigInt)), [
				1,
				ids.length,
			]),
			// eslint-disable-next-line @typescript-eslint/naming-convention
			attention_mask: new ort.Tensor('int64', BigInt64Array.from(ids.map(() => 1n)), [
				1,
				ids.length,
			]),
		});

		return Array.from(output.last_hidden_state.data as Float32Array);
	};
}

export type Verifier = ReturnType<typeof createVerifier>;
