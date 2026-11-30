import type { RetrievalDetails, TutorRequest } from "./course-types.ts";
import { corpusPassage, mountainCarDocuments, mountainCarSeed } from "./rag-corpus.ts";
import type { ServerRuntime } from "./server-runtime.ts";
import { retrievePassages } from "./tutor-engine.ts";
import { hostedService } from "./hosted-service.ts";

export function localServiceUrl(env: ServerRuntime): URL | null {
  if (!env.COURSEMENTOR_LOCAL_RAG_URL) return null;
  try {
    const url = new URL(env.COURSEMENTOR_LOCAL_RAG_URL);
    if (url.protocol !== "http:" || !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)
      || url.username || url.password || url.search || url.hash || url.pathname !== "/") return null;
    return url;
  } catch { return null; }
}

/** Add history only for an unresolved reference, never merely because a question is short. */
export function retrievalQuestion(input: TutorRequest): string {
  const question = input.question.trim();
  const explicitReference = /\b(?:explain|clarify|simplify|rephrase) (?:it|that|this)\b|\b(?:that|this) (?:concept|idea|step|part|example|equation)\b|\b(?:how|why) (?:does|is|did|would) (?:it|that|this)\b/i;
  const genericFollowup = /^(?:(?:please|can you|could you)\s+)?(?:why|how|continue|go on|tell me more|(?:i(?:'m| am)?\s+)?(?:am\s+)?still confused|(?:explain|make it) (?:more simply|simpler)|(?:try )?(?:a )?different approach)[.!?]*$/i;
  const followup = explicitReference.test(question) || genericFollowup.test(question) || /\b(?:the (?:first|next) step|the key term)[.!?]*$/i.test(question);
  const prior = [...input.history].reverse().find((message) => message.role === "user" && message.content.trim().length > 12);
  return followup && prior ? `${prior.content.slice(0, 900)}\nFollow-up: ${question}`.slice(0, 2_000) : question;
}

export async function localRagHealth(env: ServerRuntime, fetcher: typeof fetch = fetch) {
  const base = localServiceUrl(env);
  if (!base) return { status: "not_configured" as const };
  try {
    const result = await fetcher(new URL("/health", base), { signal: AbortSignal.timeout(3_000), redirect: "manual" });
    if (!result.ok) return { status: "unavailable" as const };
    const body = await result.json() as Record<string, unknown>;
    if (body.status !== "ready" || body.corpusId !== mountainCarSeed.corpusId) return { status: "unavailable" as const };
    return {
      status: "ready" as const,
      model: typeof body.model === "string" ? body.model : "Local embedding model",
      dimensions: typeof body.dimensions === "number" ? body.dimensions : undefined,
      chunkCount: typeof body.chunkCount === "number" ? body.chunkCount : undefined,
    };
  } catch { return { status: "unavailable" as const }; }
}

export async function retrieveCourseEvidence(input: TutorRequest, env: ServerRuntime, fetcher: typeof fetch = fetch): Promise<RetrievalDetails> {
  const started = Date.now();
  const query = retrievalQuestion(input);
  if (input.retrievalMode === "published-semantic") return retrievePublishedEvidence(query, env, fetcher);
  if (!input.retrievalMode || input.retrievalMode === "workspace") {
    const candidates = retrievePassages(query, input.documents);
    return { method: "lexical", status: candidates.length ? "ready" : "no_match", corpusId: "workspace", candidates, latencyMs: Date.now() - started };
  }
  const common = { corpusId: mountainCarSeed.corpusId, chunkCount: mountainCarSeed.sources.length };
  if (input.retrievalMode === "mountaincar-keyword") {
    const candidates = retrievePassages(query, mountainCarDocuments)
      .map((passage) => corpusPassage(passage.documentId, passage.score)!)
      .filter(Boolean);
    return { ...common, method: "lexical", status: candidates.length ? "ready" : "no_match", candidates, latencyMs: Date.now() - started };
  }
  const unavailable: RetrievalDetails = { ...common, method: "semantic", status: "unavailable", candidates: [] };
  const base = localServiceUrl(env);
  if (!base) return unavailable;
  try {
    const result = await fetcher(new URL("/search", base), {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query, topK: 3 }),
      signal: AbortSignal.timeout(20_000), redirect: "manual",
    });
    if (!result.ok) return unavailable;
    const body = await result.json() as Record<string, unknown>;
    if (!Array.isArray(body.passages) || body.corpusId !== mountainCarSeed.corpusId) return unavailable;
    const seen = new Set<string>();
    const candidates = body.passages.slice(0, 3).flatMap((item: unknown) => {
      if (!item || typeof item !== "object") return [];
      const raw = item as Record<string, unknown>;
      if (typeof raw.documentId !== "string" || typeof raw.score !== "number" || !Number.isFinite(raw.score) || raw.score < -1 || raw.score > 1.001 || seen.has(raw.documentId)) return [];
      const passage = corpusPassage(raw.documentId, raw.score);
      if (!passage) return [];
      seen.add(raw.documentId);
      return [passage];
    });
    return {
      ...common, method: "semantic", status: candidates.length ? "ready" : "no_match", candidates,
      embeddingModel: typeof body.model === "string" ? body.model : undefined,
      dimensions: typeof body.dimensions === "number" ? body.dimensions : undefined,
      latencyMs: Date.now() - started,
    };
  } catch { return { ...unavailable, latencyMs: Date.now() - started }; }
}

async function retrievePublishedEvidence(query: string, env: ServerRuntime, fetcher: typeof fetch): Promise<RetrievalDetails> {
  const started = Date.now();
  const base = localServiceUrl(env);
  const unavailable: RetrievalDetails = { method: "semantic", status: "unavailable", corpusId: "coursementor-published-v1", candidates: [] };
  const hosted = env.COURSEMENTOR_BACKEND === 'vercel-blob';
  if (!base && !hosted) return unavailable;
  try {
    const result = hosted ? null : await fetcher(new URL("/search", base!), {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query, topK: 3, collection: "published" }),
      signal: AbortSignal.timeout(20_000), redirect: "manual",
    });
    if (result && !result.ok) return unavailable;
    const body = hosted
      ? await hostedService(env, '/search', { method: 'POST', body: { query, topK: 3, collection: 'published' } })
      : await result!.json() as Record<string, unknown>;
    if (body.corpusId !== "coursementor-published-v1" || !Array.isArray(body.passages)) return unavailable;
    const seen = new Set<string>();
    const candidates = body.passages.slice(0, 3).flatMap((item: unknown) => {
      if (!item || typeof item !== "object") return [];
      const raw = item as Record<string, unknown>;
      if (typeof raw.documentId !== "string" || raw.documentId.length > 200 || seen.has(raw.documentId)
        || typeof raw.title !== "string" || raw.title.length > 250
        || typeof raw.excerpt !== "string" || !raw.excerpt.trim() || raw.excerpt.length > 8_000
        || typeof raw.section !== "number" || !Number.isInteger(raw.section) || raw.section < 1
        || typeof raw.score !== "number" || !Number.isFinite(raw.score) || raw.score < -1 || raw.score > 1.001) return [];
      let sourceUrl: string | undefined;
      if (typeof raw.sourceUrl === "string" && raw.sourceUrl.length <= 2_000) {
        try { const url = new URL(raw.sourceUrl); if (["https:", "http:"].includes(url.protocol) && !url.username && !url.password) sourceUrl = url.href; } catch { /* Pasted notes do not need a URL. */ }
      }
      seen.add(raw.documentId);
      return [{
        documentId: raw.documentId, title: raw.title, excerpt: raw.excerpt, section: raw.section, score: raw.score,
        topic: typeof raw.topic === "string" ? raw.topic.slice(0, 400) : "Published material",
        sourceUrl, sourceType: typeof raw.sourceType === "string" ? raw.sourceType.slice(0, 100) : "published-source",
        sourceSection: typeof raw.sourceSection === "string" ? raw.sourceSection.slice(0, 250) : undefined,
      }];
    });
    return { ...unavailable, status: candidates.length ? "ready" : "no_match", candidates,
      embeddingModel: typeof body.model === "string" ? body.model : undefined,
      dimensions: typeof body.dimensions === "number" ? body.dimensions : undefined,
      chunkCount: typeof body.chunkCount === "number" ? body.chunkCount : undefined,
      latencyMs: Date.now() - started,
    };
  } catch { return { ...unavailable, latencyMs: Date.now() - started }; }
}
