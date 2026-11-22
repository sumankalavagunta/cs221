export function isLocalRequest(headers) {
  try {
    const host = new URL(`http://${headers.host ?? ''}`);
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(host.hostname)) return false;
    if (!headers.origin) return true; // same-machine server requests do not carry Origin.
    const origin = new URL(headers.origin);
    return origin.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(origin.hostname);
  } catch { return false; }
}

export function parseSearch(value) {
  if (!value || Array.isArray(value) || typeof value !== 'object'
      || typeof value.query !== 'string' || !value.query.trim() || value.query.length > 4_000
      || (value.collection !== undefined && !['seed', 'published'].includes(value.collection))
      || (value.topK !== undefined && (!Number.isInteger(value.topK) || value.topK < 1 || value.topK > 5))) {
    return null;
  }
  return { query: value.query.trim(), topK: value.topK ?? 3, ...(value.collection ? { collection: value.collection } : {}) };
}

export async function readJson(request, maximumBytes = 24_000) {
  if (!/^application\/json\b/i.test(request.headers['content-type'] ?? '')) {
    const error = new Error('Send application/json.'); error.status = 415; throw error;
  }
  const chunks = [];
  let length = 0;
  for await (const chunk of request) {
    length += chunk.length;
    if (length > maximumBytes) { const error = new Error('Request is too large.'); error.status = 413; throw error; }
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { const error = new Error('Request must contain valid JSON.'); error.status = 400; throw error; }
}
