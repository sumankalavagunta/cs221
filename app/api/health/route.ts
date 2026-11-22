import { getServerRuntime, providerIsEnabled } from "../../../lib/server-runtime.ts";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  const env = getServerRuntime();
  const live = providerIsEnabled(env);
  return Response.json({
    status: "ok",
    mode: live ? "live" : "sample",
    ...(live ? { model: env.COURSEMENTOR_MODEL!.trim() } : {}),
    externalProcessingEnabled: live,
    retrieval: "lexical",
    retrievalModes: ["workspace", "mountaincar-keyword", "mountaincar-semantic"],
    localRetrievalStatusEndpoint: "/api/rag",
  }, { headers: { "Cache-Control": "no-store" } });
}
