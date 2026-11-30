import { knowledgeService, publishedPolicy } from "../../../lib/knowledge-service.ts";
import { getServerRuntime } from "../../../lib/server-runtime.ts";
import { noStore } from "../../../lib/http-utils.ts";
export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  const env = getServerRuntime();
  try {
    const [body, policy] = await Promise.all([knowledgeService(env, "/published/corpus"), publishedPolicy(env)]);
    const corpus = (body.corpus ?? body) as Record<string, unknown>;
    if (!Array.isArray(corpus.sources)) throw new Error();
    return Response.json({ status: "ready", model: body.model, dimensions: body.dimensions, chunkCount: corpus.sources.length, corpus: { ...corpus, id: corpus.id ?? corpus.corpusId }, policy }, { headers: noStore });
  } catch {
    return Response.json({ status: env.COURSEMENTOR_LOCAL_RAG_URL || env.COURSEMENTOR_BACKEND === 'vercel-blob' ? "unavailable" : "not_configured", corpus: { id: "coursementor-published-v1", title: "Published course materials", sources: [] }, policy: null }, { headers: noStore });
  }
}
