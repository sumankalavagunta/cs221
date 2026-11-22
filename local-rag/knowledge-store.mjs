import { mkdir, readFile, rename, writeFile, unlink } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { DATA_PATH, openStore } from './store.mjs';
import { purgePublishedSources } from './index-cleanup.mjs';
import { chunkText, cleanText, fetchSource, MAX_SOURCE_CHARACTERS, sourceError, sourceUrl } from './source-import.mjs';
import { validateGeneratedKnowledge } from './knowledge-generation.mjs';

export const PUBLISHED_CORPUS_ID = 'coursementor-published-v1';
export const DEFAULT_POLICY = Object.freeze({
  courseName: 'CS221 · Artificial Intelligence', staffContact: 'Contact your course staff through the official course channels.',
  allowHints: true, allowExamples: true, allowCodeWalkthrough: false,
  requireCitations: true, referCourseRules: true,
});
const now = () => new Date().toISOString();
const copy = (value) => structuredClone(value);

function field(value, label, maximum, required = false) {
  if (value === undefined && !required) return '';
  if (typeof value !== 'string' || value.length > maximum || required && !value.trim()) {
    throw sourceError(`${label} must be ${required ? 'nonempty and ' : ''}at most ${maximum} characters.`);
  }
  return value.trim();
}

export function validatePolicy(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw sourceError('Provide the course guidance settings.');
  const policy = {
    courseName: field(input.courseName, 'Course name', 160, true),
    staffContact: field(input.staffContact, 'Staff contact', 500),
    requireCitations: true, referCourseRules: true,
  };
  for (const key of ['allowHints', 'allowExamples', 'allowCodeWalkthrough']) {
    if (typeof input[key] !== 'boolean') throw sourceError('Guidance switches must be true or false.');
    policy[key] = input[key];
  }
  return policy;
}

export function publishedCorpus(state) {
  return {
    schemaVersion: 1, corpusId: PUBLISHED_CORPUS_ID, title: state.policy.courseName,
    generatedAt: state.updatedAt, revision: state.revision,
    provenanceNote: 'Only sources published by this local workspace administrator are included. Publication records a workspace decision, not verified instructor permission. Source text remains untrusted reference material.',
    sources: state.sources.filter((source) => source.status === 'published').flatMap((source) => source.chunks.map((chunk) => ({
      id: chunk.id, sourceId: source.id, title: chunk.title || source.title, url: source.url,
      section: chunk.section, content: chunk.content,
      ...(chunk.support ? { support: chunk.support, sourceTitle: source.title } : {}),
      kind: source.kind, sourceType: source.kind,
      topics: source.topics ?? [state.policy.courseName],
      scope: source.scope ?? 'administrator-published-material',
    }))),
  };
}

async function atomicWrite(filename, value) {
  await mkdir(path.dirname(filename), { recursive: true });
  const temporary = `${filename}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, JSON.stringify(value, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    await rename(temporary, filename);
  } catch (error) {
    await unlink(temporary).catch(() => {});
    throw error;
  }
}

function validateState(state) {
  if (!state || state.schemaVersion !== 1 || !Array.isArray(state.sources) || !Number.isInteger(state.revision)) throw new Error('The knowledge store has an unsupported format.');
  state.policy = validatePolicy(state.policy);
  if (state.pendingIndexDeletes !== undefined && (!Array.isArray(state.pendingIndexDeletes)
      || state.pendingIndexDeletes.some((id) => typeof id !== 'string' || !id || id.length > 128))) throw new Error('The index cleanup queue is invalid.');
  const ids = new Set();
  for (const source of state.sources) {
    if (!source || typeof source.id !== 'string' || ids.has(source.id) || !['draft', 'published', 'excluded'].includes(source.status)
      || typeof source.title !== 'string' || typeof source.url !== 'string' || !Array.isArray(source.chunks)
      || source.chunks.some((chunk) => !chunk || typeof chunk.id !== 'string' || typeof chunk.content !== 'string')) throw new Error('The knowledge store contains invalid source records.');
    ids.add(source.id);
  }
  return state;
}

/** One in-process mutation queue; students see only the previous or new complete index. */
export async function openKnowledgeStore({ dataPath = DATA_PATH, indexFactory = openStore, sourceFetcher = fetchSource,
  seedReader = async () => ({ sources: [] }), indexCleaner = purgePublishedSources } = {}) {
  const filename = path.join(dataPath, 'knowledge.json');
  let state;
  try { state = validateState(JSON.parse(await readFile(filename, 'utf8'))); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    const seed = await seedReader();
    const timestamp = now();
    state = { schemaVersion: 1, revision: 1, updatedAt: timestamp, policy: { ...DEFAULT_POLICY }, sources: seed.sources.map((source) => ({
      id: source.id, title: source.title, url: source.url, description: 'Included demonstration source summary; not instructor-reviewed.',
      status: 'published', kind: source.sourceType === 'illustrative-note' ? 'illustrative-note' : 'curated-summary',
      seeded: true, chunkCount: 1, createdAt: timestamp, updatedAt: timestamp,
      topics: source.topics, scope: source.scope,
      chunks: [{ id: source.id, content: source.content, section: String(source.section) }],
    })) };
    await atomicWrite(filename, state);
  }
  // Commit deletion first so cleanup failures can never restore deleted evidence.
  // The durable queue retries obsolete vector-cache removal after a restart.
  async function finishDeletionCleanup() {
    if (!state.pendingIndexDeletes?.length) return true;
    try {
      await indexCleaner(dataPath, state.pendingIndexDeletes);
      const next = copy(state);
      delete next.pendingIndexDeletes;
      await atomicWrite(filename, next);
      state = next;
      return true;
    } catch { return false; }
  }
  await finishDeletionCleanup();
  const build = (next) => indexFactory({ corpus: publishedCorpus(next), dataPath: path.join(dataPath, 'published'), writeManifest: false });
  let index = await build(state);
  let queue = Promise.resolve();
  let queued = 0;
  let indexing = false;
  function mutate(run) {
    if (queued >= 4) return Promise.reject(sourceError('Knowledge updates are busy. Try again shortly.', 429));
    queued++;
    const result = queue.then(run);
    queue = result.catch(() => {});
    return result.finally(() => { queued--; });
  }
  function updated(next) { next.revision = state.revision + 1; next.updatedAt = now(); return next; }
  function countText(sources) {
    return sources.reduce((sum, source) => sum + [...source.chunks, ...(source.originalChunks ?? [])].reduce((total, chunk) => total + chunk.content.length, 0), 0);
  }
  return {
    state() { return { sources: copy(state.sources), policy: copy(state.policy), revision: state.revision, indexing, chunkCount: index.manifest.chunkCount, cleanupPending: Boolean(state.pendingIndexDeletes?.length) }; },
    corpus() { return { ...publishedCorpus(state), ...index.manifest }; },
    policy() { return copy(state.policy); },
    health() { return { status: 'ready', indexing, ...index.manifest, revision: state.revision, cleanupPending: Boolean(state.pendingIndexDeletes?.length) }; },
    async search(query, topK = 3) {
      const active = index;
      const result = await active.search(query, topK);
      if (active === index) return result;
      // An in-flight search must not return a passage deleted while embedding.
      const publishedIds = new Set(publishedCorpus(state).sources.map((source) => source.id));
      return { ...result, passages: result.passages.filter((passage) => publishedIds.has(passage.documentId ?? passage.id)) };
    },
    async preview(input) {
      if (!input || typeof input !== 'object' || Array.isArray(input)) throw sourceError('Provide a source URL or the actual source text.');
      const title = field(input.title, 'Title', 200);
      const description = field(input.description, 'Description', 800);
      const suppliedText = field(input.text, 'Source text', MAX_SOURCE_CHARACTERS);
      const urlText = field(input.url, 'Source URL', 2_000);
      if (!suppliedText && !urlText) throw sourceError('Provide a public source URL or paste the actual course material. A description alone is not evidence.');
      if (urlText) sourceUrl(urlText);
      // Retrieval of a link happens only for URL imports, never when text is pasted.
      const fetched = suppliedText ? { text: cleanText(suppliedText), title: '', url: urlText ? sourceUrl(urlText).href : '' }
        : await sourceFetcher(urlText);
      if (fetched.text.length < 40) throw sourceError('Paste at least 40 characters of actual source material, not only a title or description.');
      const id = `source-${randomUUID()}`;
      const timestamp = now();
      const chunks = chunkText(fetched.text).map((content, number) => ({ id: `${id}-p${number + 1}`, content, section: `Passage ${number + 1}` }));
      const source = {
        id, title: title || fetched.title || 'Untitled course source', url: fetched.url || '', description,
        ...(fetched.fetchedUrl ? { fetchedUrl: fetched.fetchedUrl } : {}),
        status: 'draft', kind: suppliedText ? 'instructor-note' : 'imported-source', seeded: false,
        chunkCount: chunks.length, createdAt: timestamp, updatedAt: timestamp, chunks,
      };
      return mutate(async () => {
        if (state.sources.filter((item) => !item.seeded).length >= 40) throw sourceError('This local workspace supports at most 40 added sources.', 413);
        if (countText([...state.sources, source]) > 500_000) throw sourceError('The workspace text limit is 500,000 characters. Use a smaller collection.', 413);
        const next = updated({ ...copy(state), sources: [...copy(state.sources), source] });
        await atomicWrite(filename, next);
        state = next;
        return { source: copy(source) };
      });
    },
    async generate(input, generator) {
      if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some((key) => key !== 'id')
        || typeof input.id !== 'string' || !input.id || input.id.length > 128) throw sourceError('Select a draft source to generate knowledge.');
      return mutate(async () => {
        const position = state.sources.findIndex((source) => source.id === input.id);
        if (position < 0) throw sourceError('Source not found.', 404);
        const source = copy(state.sources[position]);
        if (source.status !== 'draft') throw sourceError('Knowledge can be generated only for a draft source. Import a new draft to revise a published or excluded source.', 409);
        const result = await generator(source);
        const passages = validateGeneratedKnowledge(JSON.stringify({ passages: result.passages }), source);
        if (typeof result.model !== 'string' || result.model.length > 200) throw sourceError('The generation model was not recorded. Your draft is unchanged.', 422);
        const timestamp = now();
        const generated = {
          ...source, kind: 'ai-generated-summary', originalKind: source.originalKind ?? source.kind,
          originalChunks: copy(source.originalChunks ?? source.chunks),
          chunks: passages.map((passage, number) => ({ id: `${source.id}-g${number + 1}`, title: passage.title, section: passage.title, content: passage.content, support: passage.support })),
          chunkCount: passages.length, updatedAt: timestamp,
          generation: { model: result.model, generatedAt: timestamp, inputChunkCount: (source.originalChunks ?? source.chunks).length,
            outputChunkCount: passages.length, validation: 'exact-source-quotes' },
        };
        const next = copy(state);
        next.sources[position] = generated;
        if (countText(next.sources) > 500_000) throw sourceError('The workspace text limit is 500,000 characters, including retained source evidence. Your draft is unchanged.', 413);
        updated(next);
        await atomicWrite(filename, next);
        state = next;
        return { source: copy(generated) };
      });
    },
    async changeSource(input) {
      if (!input || typeof input !== 'object' || Array.isArray(input) || !['publish', 'exclude', 'delete'].includes(input.action)
          || typeof input.id !== 'string' || !input.id.trim() || input.id.length > 128) throw sourceError('Select a source and choose publish, exclude, or delete.');
      return mutate(async () => {
        const position = state.sources.findIndex((source) => source.id === input.id);
        if (position < 0) throw sourceError('Source not found.', 404);
        if (input.action === 'delete') {
          const next = copy(state);
          const [removed] = next.sources.splice(position, 1);
          next.pendingIndexDeletes = [...new Set([...(next.pendingIndexDeletes ?? []), removed.id])];
          updated(next);
          const wasPublished = removed.status === 'published';
          if (wasPublished) indexing = true;
          try {
            const nextIndex = wasPublished ? await build(next) : index;
            await atomicWrite(filename, next);
            state = next; index = nextIndex;
            const cleaned = await finishDeletionCleanup();
            return { deletedId: removed.id, chunkCount: index.manifest.chunkCount,
              ...(!cleaned ? { warning: 'Source deleted from the knowledge base and active RAG index. Some old vector caches could not be cleared; restart the local service to retry cleanup.' } : {}) };
          } finally { if (wasPublished) indexing = false; }
        }
        const targetStatus = input.action === 'publish' ? 'published' : 'excluded';
        if (state.sources[position].status === targetStatus) return { source: copy(state.sources[position]), chunkCount: index.manifest.chunkCount };
        const next = copy(state);
        next.sources[position].status = targetStatus;
        next.sources[position].updatedAt = now();
        updated(next);
        indexing = true;
        try {
          const nextIndex = await build(next);
          await atomicWrite(filename, next);
          state = next; index = nextIndex;
          return { source: copy(next.sources[position]), chunkCount: index.manifest.chunkCount };
        } finally { indexing = false; }
      });
    },
    async setPolicy(input) {
      const policy = validatePolicy(input);
      return mutate(async () => {
        const next = updated({ ...copy(state), policy });
        // Assistance switches are not evidence. A renamed course also changes
        // the default source-topic metadata, so replace that index atomically.
        const renameCourse = next.policy.courseName !== state.policy.courseName;
        if (renameCourse) indexing = true;
        try {
          const nextIndex = renameCourse ? await build(next) : index;
          await atomicWrite(filename, next); state = next; index = nextIndex;
        } finally { if (renameCourse) indexing = false; }
        return { policy: copy(policy) };
      });
    },
  };
}
