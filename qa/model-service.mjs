// QA-only companion: actual storage, embeddings, validation, and HTTP routes;
// OpenRouter transport is a deterministic fixture. Never calls a real provider.
import { openStore } from '../local-rag/store.mjs';
import { openKnowledgeStore } from '../local-rag/knowledge-store.mjs';
import { openModelStore } from '../local-rag/model-store.mjs';
import { createRagServer } from '../local-rag/server.mjs';

if (process.env.CLOUDFLARE_ENV !== 'qa' || !process.env.COURSEMENTOR_RAG_DATA_DIR?.includes('admin-qa-data-')) {
  throw new Error('The fixture companion requires isolated QA configuration.');
}
const fetcher = async (url, options) => {
  if (String(url) !== 'https://openrouter.ai/api/v1/chat/completions') throw new Error('Unexpected QA transport URL.');
  const request = JSON.parse(options.body);
  const input = JSON.parse(request.messages.find(message => message.role === 'user').content);
  if (input.question?.includes('QA_PROVIDER_FAILURE')) return Response.json({ error: 'Fixture provider failure' }, { status: 503 });
  let content;
  if (input.chunks) {
    const chunk = input.chunks[0];
    content = JSON.stringify({ passages: [{ title: 'Energy storage and release', content: chunk.content,
      support: [{ sourceChunkId: chunk.id, quote: chunk.content.slice(0, 100) }] }] });
  } else if (input.task === 'classify_assistance') {
    content = JSON.stringify({ decision: input.assistanceContext?.restrictedTask ? 'hint_only' : 'concept' });
  } else if (input.task === 'review_assistance') {
    content = JSON.stringify({ decision: 'allow' });
  } else if (input.task === undefined && typeof input.question === 'string' && Array.isArray(input.references)) {
    const evidence = input.references[0]?.text ?? '';
    content = evidence.includes('Violet Pendulum')
      ? 'The Violet Pendulum stores energy in a spring before release. Releasing it turns stored spring energy into motion [1]. What happens when the latch is released?'
      : 'The provided course passage describes how the system changes over time [1]. Which part would you like to explore?';
  } else throw new Error('Unexpected QA completion stage.');
  return Response.json({ choices: [{ message: { content }, finish_reason: 'stop' }] });
};
const runtime = { status: 'initializing', progress: 'Preparing isolated QA data' };
const server = createRagServer({ runtime });
server.listen(Number(process.env.COURSEMENTOR_RAG_PORT || 4319), '127.0.0.1');
try {
  runtime.store = await openStore();
  runtime.knowledge = await openKnowledgeStore();
  runtime.models = await openModelStore({ fetcher });
  runtime.status = 'ready'; runtime.progress = 'QA provider fixture and real vector search ready';
  console.log('QA transport is mocked. Real OpenRouter calls are disabled in this fixture service.');
} catch { runtime.status = 'error'; console.error('QA model service initialization failed.'); }
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.close(() => process.exit(0)));
