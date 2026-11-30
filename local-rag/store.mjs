import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { LocalIndex } from 'vectra';
import { embed, MODEL, MODEL_REVISION, DIMENSIONS } from './embeddings.mjs';

export const SEED_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'mountaincar.seed.json');
export const DATA_PATH = process.env.COURSEMENTOR_RAG_DATA_DIR
  ? path.resolve(process.env.COURSEMENTOR_RAG_DATA_DIR)
  : path.join(path.dirname(fileURLToPath(import.meta.url)), '.data');
// A provisional abstention threshold, not a probability of correctness.
// Report failures on the checked-in smoke set; do not claim calibration.
export const MIN_SIMILARITY = 0.30;

export function validateSeed(value) {
  if (!value || value.schemaVersion !== 1 || typeof value.corpusId !== 'string'
      || !Array.isArray(value.sources) || value.sources.length < 1 || value.sources.length > 200) {
    throw new Error('Invalid seed: expected schemaVersion 1 and 1–200 source passages.');
  }
  const ids = new Set();
  for (const source of value.sources) {
    if (!source || !/^[a-z0-9][a-z0-9._-]{0,100}$/i.test(source.id)
        || ids.has(source.id) || typeof source.content !== 'string' || !source.content.trim()
        || source.content.length > 8_000 || typeof source.title !== 'string'
        || !source.title.trim() || source.title.length > 250 || typeof source.kind !== 'string'
        || typeof source.url !== 'string' || !/^https:\/\//.test(source.url)) {
      throw new Error('Invalid seed source: check unique IDs, content, title, kind, and HTTPS provenance.');
    }
    ids.add(source.id);
  }
  return value;
}

export async function readSeed() {
  return validateSeed(JSON.parse(await readFile(SEED_PATH, 'utf8')));
}

export function passagesFromResults(results, topK = 3) {
  return results.filter(({ score }) => Number.isFinite(score) && score >= MIN_SIMILARITY)
    .slice(0, topK).map(({ item, score }) => ({
      documentId: item.id,
      title: item.metadata.title,
      topic: item.metadata.topic,
      excerpt: item.metadata.content,
      section: item.metadata.ordinal,
      sourceSection: item.metadata.sourceSection,
      sourceUrl: item.metadata.url,
      sourceType: item.metadata.sourceType ?? item.metadata.kind,
      score: Math.round(score * 10_000) / 10_000,
    }));
}

export async function openStore({ onProgress = () => {}, corpus: suppliedCorpus, dataPath = DATA_PATH, writeManifest = true } = {}) {
  const corpus = suppliedCorpus ?? await readSeed();
  const fingerprint = createHash('sha256')
    .update(JSON.stringify({ corpus, model: MODEL, modelRevision: MODEL_REVISION, dimensions: DIMENSIONS, dtype: 'q8', version: 2 }))
    .digest('hex');
  // New corpus/model versions use a new cache directory. Admin source deletion
  // separately purges historical published caches containing the removed source.
  const indexPath = path.join(dataPath, fingerprint.slice(0, 20));
  const index = new LocalIndex(indexPath);
  // A persisted vector index (or empty collection) needs no model until search.
  let cached = false;
  if (await index.isIndexCreated()) {
    const items = await index.listItems();
    cached = items.length === corpus.sources.length && items.every((item) =>
      item.vector.length === DIMENSIONS && item.vector.every(Number.isFinite));
  }
  if (!cached) {
    if (!await index.isIndexCreated()) await index.createIndex({ version: 1 });
    const items = [];
    for (let i = 0; i < corpus.sources.length; i++) {
      const source = corpus.sources[i];
      onProgress(`Embedding passage ${i + 1} of ${corpus.sources.length}`);
      const vector = await embed(`${source.title}\n${source.section ?? ''}\n${source.content}`);
      items.push({ id: source.id, vector, metadata: {
        sourceId: source.sourceId ?? source.id,
        title: source.title,
        content: source.content,
        topic: (source.topics ?? ['Mountain Car']).join(', '),
        ordinal: i + 1,
        sourceSection: String(source.section ?? ''),
        url: source.url,
        kind: source.kind,
        sourceType: source.sourceType ?? source.kind,
        corpusId: corpus.corpusId,
      } });
    }
    await index.beginUpdate();
    try {
      for (const item of items) await index.upsertItem(item);
      await index.endUpdate();
    } catch (error) { index.cancelUpdate(); throw error; }
  }
  await mkdir(dataPath, { recursive: true });
  const manifest = {
    schemaVersion: 1, corpusId: corpus.corpusId, model: MODEL, modelRevision: MODEL_REVISION, dimensions: DIMENSIONS,
    dtype: 'q8', chunkCount: corpus.sources.length, fingerprint,
    index: path.relative(path.dirname(path.dirname(fileURLToPath(import.meta.url))), path.join(indexPath, 'index.json')).split(path.sep).join('/'),
    minimumSimilarity: MIN_SIMILARITY,
  };
  if (writeManifest) await writeFile(path.join(dataPath, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  return {
    manifest,
    corpus,
    async search(query, topK = 3) {
      const started = performance.now();
      if (!corpus.sources.length) return { ...manifest, passages: [], latencyMs: 0 };
      const vector = await embed(query);
      const results = await index.queryItems(vector, query, topK);
      return {
        ...manifest,
        passages: passagesFromResults(results, topK),
        latencyMs: Math.round(performance.now() - started),
      };
    },
  };
}
