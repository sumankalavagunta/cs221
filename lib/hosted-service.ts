import type { ServerRuntime } from './server-runtime.ts';
import { HttpError } from './http-utils.ts';

export async function hostedService(env: ServerRuntime, path: string,
  options: { method?: 'GET' | 'POST'; body?: unknown; admin?: boolean; signal?: AbortSignal } = {},
): Promise<Record<string, unknown>> {
  try {
    const { dispatchHostedService } = await import('../local-rag/hosted-backend.mjs');
    return await dispatchHostedService(path, options, env) as Record<string, unknown>;
  } catch (error) {
    // Log diagnostic identifiers only, never Blob/provider credentials or source text.
    const diagnostic = error as { name?: string; code?: string };
    const missingModule = diagnostic?.code === 'MODULE_NOT_FOUND' ? (error as Error).message.match(/Cannot find module '([^']+)'/)?.[1] : undefined;
    console.error('Hosted knowledge operation failed', { path, name: diagnostic?.name, code: diagnostic?.code, missingModule });
    const problem = error as { status?: number; message?: string };
    const status = [400, 404, 408, 409, 413, 415, 422, 429].includes(problem?.status ?? 0) ? problem.status! : 503;
    throw new HttpError(status < 500 && typeof problem.message === 'string' ? problem.message.slice(0, 500)
      : 'The hosted knowledge service is unavailable. Check the deployment storage and model settings.', status);
  }
}
