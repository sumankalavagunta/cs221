export interface ModelOption {
  id: string;
  name: string;
}

const MODEL_LIST_URL = "https://openrouter.ai/api/v1/models";
const CACHE_TTL_MS = 10 * 60 * 1_000;

export function filterTextModels(value: unknown): ModelOption[] {
  if (!value || typeof value !== "object" || !("data" in value) || !Array.isArray(value.data)) {
    return [];
  }
  const unique = new Map<string, ModelOption>();
  for (const item of value.data) {
    if (!item || typeof item !== "object") continue;
    const { id, name, architecture, endpoints } = item;
    if (typeof id !== "string" || typeof name !== "string" || !id || !name || id.length > 200 || name.length > 200) continue;
    if (!Array.isArray(architecture?.input_modalities) || !Array.isArray(architecture?.output_modalities)) continue;
    if (!architecture.input_modalities.includes("text") || !architecture.output_modalities.includes("text")) continue;
    if (Array.isArray(endpoints) && !endpoints.includes("/api/v1/chat/completions")) continue;
    unique.set(id, { id, name });
  }
  return [...unique.values()].sort((a, b) => a.name.localeCompare(b.name)).slice(0, 1_000);
}

export function createModelCatalogLoader(fetcher: typeof fetch = fetch, now = Date.now) {
  let cached: { models: ModelOption[]; expiresAt: number } | undefined;
  let pending: Promise<ModelOption[]> | undefined;
  return async function getModels(): Promise<ModelOption[]> {
    if (cached && cached.expiresAt > now()) return cached.models;
    if (pending) return pending;
    pending = (async () => {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 10_000);
      try {
        // Public metadata only: no API key or course data is used by this endpoint.
        const response = await fetcher(MODEL_LIST_URL, { signal: controller.signal });
        if (!response.ok) throw new Error("Model catalog unavailable");
        const models = filterTextModels(await response.json());
        if (!models.length) throw new Error("No text models returned");
        cached = { models, expiresAt: now() + CACHE_TTL_MS };
        return models;
      } finally {
        clearTimeout(timeout);
        pending = undefined;
      }
    })();
    return pending;
  };
}

export const getOpenRouterModels = createModelCatalogLoader();
