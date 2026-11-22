import { getServerRuntime } from "./server-runtime.ts";
import { requireAdmin } from "./admin-auth.ts";
import { knowledgeService } from "./knowledge-service.ts";
import { checkSameOrigin, readJsonObject, noStore, errorResponse } from "./http-utils.ts";

export async function adminRoute(request: Request, servicePath: string): Promise<Response> {
  try {
    checkSameOrigin(request);
    const env = getServerRuntime();
    await requireAdmin(request, env);
    const post = request.method === "POST";
    const body = post ? await readJsonObject(request, servicePath === "/admin/preview" ? 650_000 : 24_000) : undefined;
    const result = await knowledgeService(env, servicePath, { method: post ? "POST" : "GET", body, admin: true });
    return Response.json(result, { headers: noStore });
  } catch (error) { return errorResponse(error); }
}
