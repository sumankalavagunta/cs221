import { localRagHealth } from "../../../lib/local-rag-client.ts";
import { publicCorpus } from "../../../lib/rag-corpus.ts";
import { getServerRuntime } from "../../../lib/server-runtime.ts";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  return Response.json({ ...await localRagHealth(getServerRuntime()), corpus: publicCorpus() }, { headers: { "Cache-Control": "no-store" } });
}
