export class HttpError extends Error {
  status: number;
  constructor(message: string, status = 400) { super(message); this.status = status; }
}

export const noStore = { "Cache-Control": "no-store" };

export function checkSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const target = new URL(request.url);
  // Native Next may construct request.url with its internal listening hostname.
  // The HTTP Host remains the browser-facing authority, including on Vercel.
  const host = request.headers.get('host') ?? target.host;
  const forwardedProtocol = request.headers.get('x-forwarded-proto');
  const protocol = forwardedProtocol === 'https' || forwardedProtocol === 'http' ? `${forwardedProtocol}:` : target.protocol;
  let matches = !origin;
  if (origin) {
    try { const supplied = new URL(origin); matches = supplied.origin === `${protocol}//${host}`; } catch { matches = false; }
  }
  if (!matches || request.headers.get("sec-fetch-site") === "cross-site") {
    throw new HttpError("Requests must come from this application.", 403);
  }
}

export async function readJsonObject(request: Request, limit = 160_000): Promise<Record<string, unknown>> {
  if (request.headers.get("content-type")?.split(";", 1)[0].trim() !== "application/json") throw new HttpError("Send application/json.", 415);
  if (!request.body) throw new HttpError("The request body is empty.");
  if (Number(request.headers.get("content-length") || 0) > limit) throw new HttpError("The request is too large.", 413);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > limit) { await reader.cancel(); throw new HttpError("The request is too large.", 413); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(length);
  let position = 0;
  for (const chunk of chunks) { bytes.set(chunk, position); position += chunk.length; }
  try {
    const value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error();
    return value;
  } catch { throw new HttpError("Send a valid JSON object."); }
}

export function errorResponse(error: unknown): Response {
  const status = error instanceof HttpError ? error.status : 500;
  return Response.json({ error: error instanceof HttpError ? error.message : "The request could not be completed. Please try again." }, { status, headers: noStore });
}
