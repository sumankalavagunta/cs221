import { getOpenRouterModels } from "../../../lib/openrouter-models.ts";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  try {
    return Response.json({ models: await getOpenRouterModels() }, {
      headers: { "Cache-Control": "public, max-age=600" },
    });
  } catch {
    return Response.json({
      models: [],
      error: "The model list is temporarily unavailable. You can enter an OpenRouter model ID manually.",
    }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
