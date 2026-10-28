import { env, pipeline } from '@huggingface/transformers';
import { MODEL_PATH, type EmbedRequest, type EmbedResponse } from './protocol';

interface Extractor {
	(
		text: string,
		options: { pooling: 'none'; normalize: boolean },
	): Promise<{ data: Float32Array }>;
}

// The student ships with the app; never look for it on the Hugging Face hub.
env.allowLocalModels = true;
env.allowRemoteModels = false;
env.localModelPath = '/models/';

// Loaded on first use: the weights are large, and most visits never post.
let extractor: Promise<Extractor> | undefined;

const load = () =>
	(extractor ??= pipeline('feature-extraction', MODEL_PATH, {
		dtype: 'q8',
	}) as unknown as Promise<Extractor>);

const scope = self as unknown as {
	onmessage: ((event: MessageEvent<EmbedRequest>) => void) | null;
	postMessage: (message: EmbedResponse) => void;
};

scope.onmessage = async ({ data }) => {
	try {
		const run = await load();
		// The graph already pools and normalises: its `last_hidden_state` is the finished vector.
		const output = await run(data.text, { pooling: 'none', normalize: false });
		scope.postMessage({ id: data.id, vector: Array.from(output.data) });
	} catch (error) {
		extractor = undefined;
		scope.postMessage({ id: data.id, error: String(error) });
	}
};
