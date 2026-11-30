import { fileURLToPath } from 'node:url';
import path from 'node:path';
import os from 'node:os';
import { pipeline, env } from '@huggingface/transformers';

export const MODEL = 'Xenova/all-MiniLM-L6-v2';
export const MODEL_REVISION = '751bff37182d3f1213fa05d7196b954e230abad9';
export const DIMENSIONS = 384;
export const CACHE_PATH = process.env.COURSEMENTOR_MODEL_CACHE_DIR
  ? path.resolve(process.env.COURSEMENTOR_MODEL_CACHE_DIR)
  : process.env.COURSEMENTOR_BACKEND === 'vercel-blob'
    ? path.join(os.tmpdir(), 'coursementor-model-cache')
    : path.join(path.dirname(fileURLToPath(import.meta.url)), '.cache');
env.cacheDir = CACHE_PATH;
// Models download once to this local directory. Source text and questions never
// leave this process to create embeddings; inference runs on the local CPU.
let extractorPromise;
export function loadEmbedder() {
  extractorPromise ??= pipeline('feature-extraction', MODEL, {
    dtype: 'q8', device: 'cpu', revision: MODEL_REVISION,
  }).catch((error) => { extractorPromise = undefined; throw error; });
  return extractorPromise;
}

export async function embed(text) {
  const extractor = await loadEmbedder();
  const result = await extractor(text, { pooling: 'mean', normalize: true });
  const vector = Array.from(result.data);
  if (vector.length !== DIMENSIONS || vector.some((value) => !Number.isFinite(value))) {
    throw new Error('Embedding model returned an invalid vector.');
  }
  return vector;
}
