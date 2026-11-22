import { mkdir, readFile, rename, writeFile, unlink, chmod } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { DATA_PATH } from './store.mjs';
import { sourceError } from './source-import.mjs';

const ENDPOINT = 'https://openrouter.ai/api/v1/chat/completions';
const blank = () => ({ schemaVersion: 1, model: '', apiKey: '', allowExternal: false });
const unavailable = () => sourceError('The configured model is unavailable or returned an invalid response. Check the model settings and try again.', 503);

function safeModel(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}$/.test(value.trim())) throw sourceError('Enter a valid OpenRouter model identifier of at most 200 characters.');
  return value.trim();
}
function safeKey(value) {
  if (typeof value !== 'string' || value.length > 1_024 || /[\s\u0000-\u001f\u007f]/.test(value)) throw sourceError('Enter a valid API key without spaces.');
  return value;
}
function metadata(config) {
  const hasKey = Boolean(config.apiKey);
  return { configured: Boolean(config.model && hasKey && config.allowExternal), model: config.model, hasKey, allowExternal: config.allowExternal };
}

export function validateCompletionMessages(value) {
  if (!Array.isArray(value) || value.length < 1 || value.length > 16) throw sourceError('Provide between 1 and 16 model messages.');
  let total = 0;
  const messages = value.map((message) => {
    if (!message || typeof message !== 'object' || Array.isArray(message) || Object.keys(message).some((key) => !['role', 'content'].includes(key))
      || !['system', 'user', 'assistant'].includes(message.role) || typeof message.content !== 'string' || !message.content.trim() || message.content.length > 60_000) {
      throw sourceError('Model messages must contain a supported role and bounded text content.');
    }
    total += message.content.length;
    return { role: message.role, content: message.content };
  });
  if (total > 60_000) throw sourceError('The model context exceeds the 60,000-character limit.', 413);
  return messages;
}

export function validateInternalCompletion(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some((key) => key !== 'messages')) {
    throw sourceError('The internal completion endpoint accepts messages only. Model and credentials are administrator-controlled.');
  }
  return validateCompletionMessages(input.messages);
}

async function persist(filename, value) {
  await mkdir(path.dirname(filename), { recursive: true });
  const temporary = `${filename}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, JSON.stringify(value, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    await chmod(temporary, 0o600);
    await rename(temporary, filename);
  } catch {
    await unlink(temporary).catch(() => {});
    throw sourceError('The model settings could not be saved. The previous configuration remains in use.', 503);
  }
}

async function boundedJson(response, signal) {
  if (!response.body || Number(response.headers.get('content-length') || 0) > 300_000) throw unavailable();
  const reader = response.body.getReader();
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener('abort', cancel, { once: true });
  const chunks = []; let size = 0;
  try {
    while (true) {
      if (signal.aborted) throw unavailable();
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 300_000) { await reader.cancel(); throw unavailable(); }
      chunks.push(value);
    }
  } finally { signal.removeEventListener('abort', cancel); reader.releaseLock(); }
  const joined = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { joined.set(chunk, offset); offset += chunk.length; }
  return JSON.parse(new TextDecoder().decode(joined));
}

/** The closure owns the raw key; only sanitized configuration leaves this module. */
export async function openModelStore({ dataPath = DATA_PATH, fetcher = fetch, timeoutMs } = {}) {
  if (timeoutMs !== undefined && (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30_000)) throw new Error('Invalid model request timeout.');
  const filename = path.join(dataPath, 'provider.json');
  let config = blank();
  try {
    const stored = JSON.parse(await readFile(filename, 'utf8'));
    if (stored?.schemaVersion !== 1 || typeof stored.allowExternal !== 'boolean') throw unavailable();
    config = { schemaVersion: 1, model: stored.model ? safeModel(stored.model) : '', apiKey: safeKey(stored.apiKey), allowExternal: stored.allowExternal };
    await chmod(filename, 0o600);
  } catch (error) {
    if (error.code !== 'ENOENT') throw sourceError('Stored model configuration could not be loaded. Check the local model settings file.', 503);
  }
  let updates = Promise.resolve();
  let activeCalls = 0;
  return {
    status() { return metadata(config); },
    async update(input) {
      if (!input || typeof input !== 'object' || Array.isArray(input)) throw sourceError('Provide the model settings.');
      if (Object.keys(input).some((key) => !['action', 'model', 'apiKey', 'allowExternal'].includes(key))
        || input.action !== undefined && input.action !== 'clear') throw sourceError('Unsupported model setting.');
      const run = updates.then(async () => {
        let next;
        if (input.action === 'clear') next = blank();
        else {
          if (typeof input.allowExternal !== 'boolean') throw sourceError('Choose whether external model processing is authorized.');
          const rawKey = input.apiKey === undefined || input.apiKey === '' ? config.apiKey : safeKey(input.apiKey);
          next = { schemaVersion: 1, model: safeModel(input.model), apiKey: rawKey, allowExternal: input.allowExternal };
        }
        await persist(filename, next);
        config = next;
        return { model: metadata(config) };
      });
      updates = run.catch(() => {});
      return run;
    },
    async complete(inputMessages, { purpose = 'tutoring' } = {}) {
      const messages = validateCompletionMessages(inputMessages);
      const current = { ...config };
      if (!metadata(current).configured) throw sourceError('Configure the course model and authorize external processing before generating content.', 503);
      if (activeCalls >= 2) throw sourceError('The course model is busy. Try again shortly.', 429);
      activeCalls++;
      const controller = new AbortController();
      let timer;
      const deadline = new Promise((_, reject) => {
        timer = setTimeout(() => { controller.abort(); reject(unavailable()); }, Math.min(timeoutMs ?? 30_000, purpose === 'knowledge' ? 30_000 : 20_000));
      });
      try {
        return await Promise.race([deadline, (async () => {
        const response = await fetcher(ENDPOINT, {
          method: 'POST', redirect: 'error', signal: controller.signal,
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${current.apiKey}` },
          body: JSON.stringify({ model: current.model, provider: { data_collection: 'deny' }, stream: false,
            temperature: purpose === 'knowledge' ? 0.1 : 0.3, max_tokens: purpose === 'knowledge' ? 6_000 : 800, messages }),
        });
        if (!response.ok) { void response.body?.cancel().catch(() => {}); throw unavailable(); }
        const body = await boundedJson(response, controller.signal);
        const content = body.choices?.[0]?.message?.content;
        if (typeof content !== 'string' || content.trim().length < 10 || content.length > (purpose === 'knowledge' ? 60_000 : 12_000)
          || content.includes(current.apiKey) || body.choices?.[0]?.finish_reason === 'length') throw unavailable();
        return { content: content.trim(), model: current.model };
        })()]);
      } catch { throw unavailable(); }
      finally { clearTimeout(timer); activeCalls--; }
    },
  };
}
