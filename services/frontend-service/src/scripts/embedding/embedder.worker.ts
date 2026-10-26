import { pipeline } from '@huggingface/transformers';
import { MODEL_REPO, type EmbedRequest, type EmbedResponse } from './protocol';

interface Extractor {
	(
		text: string,
		options: { pooling: 'mean'; normalize: boolean },
	): Promise<{ data: Float32Array }>;
}

// Loaded on first use: the weights are large, and most visits never post.
let extractor: Promise<Extractor> | undefined;

const load = () =>
	(extractor ??= pipeline('feature-extraction', MODEL_REPO, {
		dtype: 'q8',
	}) as unknown as Promise<Extractor>);

const scope = self as unknown as {
	onmessage: ((event: MessageEvent<EmbedRequest>) => void) | null;
	postMessage: (message: EmbedResponse) => void;
};

scope.onmessage = async ({ data }) => {
	try {
		const run = await load();
		const output = await run(`${data.kind}: ${data.text}`, {
			pooling: 'mean',
			normalize: true,
		});
		scope.postMessage({ id: data.id, vector: Array.from(output.data) });
	} catch (error) {
		extractor = undefined;
		scope.postMessage({ id: data.id, error: String(error) });
	}
};
