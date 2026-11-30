export function dispatchHostedService(path: string,
  options: { method?: 'GET' | 'POST'; body?: unknown; admin?: boolean; signal?: AbortSignal },
  env: { COURSEMENTOR_ADMIN_TOKEN?: string; BLOB_READ_WRITE_TOKEN?: string; COURSEMENTOR_BLOB_PATH?: string },
): Promise<Record<string, unknown>>;
