import { readFile, writeFile } from 'node:fs/promises';
import { openStore } from './store.mjs';
import { retrievePassages } from '../lib/tutor-engine.ts';

const dataset = JSON.parse(await readFile(new URL('../data/mountaincar.eval.json', import.meta.url), 'utf8'));
const store = await openStore();
const documents = store.corpus.sources.map((source) => ({
  id: source.id, title: source.title, content: source.content,
  topic: (source.topics ?? ['Mountain Car']).join(', '), approved: true,
}));
const rows = [];
for (const item of dataset.cases.filter((entry) => entry.testType !== 'policy')) {
  const semantic = await store.search(item.query, 3);
  const keyword = retrievePassages(item.query, documents);
  const score = (passages) => {
    const ids = passages.map((passage) => passage.documentId);
    const expected = item.expectedSourceIds;
    return {
      retrievedIds: ids,
      scores: passages.map((passage) => passage.score),
      ...(item.outOfScope ? { abstained: ids.length === 0 } : {
        hitAt3: expected.some((id) => ids.includes(id)),
        recallAt3: expected.filter((id) => ids.includes(id)).length / expected.length,
      }),
    };
  };
  rows.push({ id: item.id, query: item.query, expectedSourceIds: item.expectedSourceIds,
    outOfScope: item.outOfScope === true, keyword: score(keyword), semantic: score(semantic.passages),
    semanticLatencyMs: semantic.latencyMs });
}
const positives = rows.filter((row) => !row.outOfScope);
const summary = Object.fromEntries(['keyword', 'semantic'].map((method) => [method, {
  positiveCases: positives.length,
  hitsAt3: positives.filter((row) => row[method].hitAt3).length,
  meanRecallAt3: positives.reduce((sum, row) => sum + row[method].recallAt3, 0) / positives.length,
  outOfScopeAbstentions: rows.filter((row) => row.outOfScope && row[method].abstained).length,
  outOfScopeCases: rows.filter((row) => row.outOfScope).length,
}]));
const report = {
  generatedAt: new Date().toISOString(),
  description: dataset.description,
  method: 'Same curated corpus, top 3 passages. Semantic cosine threshold 0.30; keyword baseline uses its existing coverage threshold. Author-created development cases only; no statistical significance or learning-gain claim.',
  manifest: store.manifest, summary, rows,
};
await writeFile(new URL('./evaluation-results.json', import.meta.url), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(summary, null, 2));
console.log('Per-query observations saved to local-rag/evaluation-results.json. Policy cases must be checked through the tutor API separately.');
