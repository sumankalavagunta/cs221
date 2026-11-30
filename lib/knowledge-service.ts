import type { AssistancePolicy } from "./course-types.ts";
import type { ServerRuntime } from "./server-runtime.ts";
import { localServiceUrl } from "./local-rag-client.ts";
import { HttpError } from "./http-utils.ts";
import { hostedService } from "./hosted-service.ts";

export async function knowledgeService(
  env: ServerRuntime,
  path: string,
  options: { method?: "GET" | "POST"; body?: unknown; admin?: boolean; signal?: AbortSignal } = {},
  fetcher: typeof fetch = fetch,
): Promise<Record<string, unknown>> {
  if (env.COURSEMENTOR_BACKEND === 'vercel-blob') return hostedService(env, path, options);
  const base = localServiceUrl(env);
  if (!base) throw new HttpError("The local knowledge service is not configured. Start npm run demo.", 503);
  try {
    const result = await fetcher(new URL(path, base), {
      method: options.method ?? "GET", redirect: "manual", signal: options.signal
        ? AbortSignal.any([options.signal, AbortSignal.timeout(options.method === "POST" ? 60_000 : 8_000)])
        : AbortSignal.timeout(options.method === "POST" ? 60_000 : 8_000),
      headers: {
        ...(options.body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(options.admin ? { Authorization: `Bearer ${env.COURSEMENTOR_ADMIN_TOKEN ?? ""}` } : {}),
      },
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
    });
    if (result.status >= 300 && result.status < 400) throw new HttpError("The knowledge service returned an unexpected redirect.", 503);
    const body = await result.json() as Record<string, unknown>;
    if (!result.ok) {
      if (result.status === 401 || result.status === 403) throw new HttpError("The knowledge service needs matching admin configuration. Restart npm run demo.", 503);
      const status = [400, 404, 409, 413, 415, 422, 429].includes(result.status) ? result.status : 503;
      throw new HttpError(status < 500 && typeof body.error === "string" ? body.error.slice(0, 500) : "The local knowledge service is unavailable. Check its terminal and retry.", status);
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error();
    return body;
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError("The local knowledge service is unavailable. Start or restart npm run demo and retry.", 503);
  }
}

export async function publishedPolicy(env: ServerRuntime, fetcher: typeof fetch = fetch): Promise<AssistancePolicy> {
  const body = await knowledgeService(env, "/published/policy", {}, fetcher);
  const value = (body.policy ?? body) as Record<string, unknown>;
  if (typeof value.courseName !== "string" || value.courseName.length > 160 || typeof value.staffContact !== "string" || value.staffContact.length > 500
    || ["allowHints", "allowExamples", "allowCodeWalkthrough"].some(key => typeof value[key] !== "boolean")) {
    throw new HttpError("The published course guidance could not be loaded.", 503);
  }
  return {
    courseName: value.courseName, staffContact: value.staffContact,
    allowHints: value.allowHints as boolean, allowExamples: value.allowExamples as boolean,
    allowCodeWalkthrough: value.allowCodeWalkthrough as boolean, requireCitations: true, referCourseRules: true,
  };
}
