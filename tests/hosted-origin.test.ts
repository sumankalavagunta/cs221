import test from 'node:test';
import assert from 'node:assert/strict';
import { checkSameOrigin } from '../lib/http-utils.ts';

test('native Next validates the browser-facing host rather than its internal URL', () => {
  assert.doesNotThrow(() => checkSameOrigin(new Request('http://localhost:3005/api/student/tutor', {
    headers: { host: '127.0.0.1:3005', origin: 'http://127.0.0.1:3005', 'sec-fetch-site': 'same-origin' },
  })));
  assert.doesNotThrow(() => checkSameOrigin(new Request('http://localhost:3000/api/admin/model', {
    headers: { host: 'coursementor-ai.vercel.app', origin: 'https://coursementor-ai.vercel.app', 'x-forwarded-proto': 'https' },
  })));
});
test('different origins and cross-site browser requests remain rejected', () => {
  const cases: HeadersInit[] = [
    { host: 'coursementor-ai.vercel.app', origin: 'https://attacker.example', 'x-forwarded-proto': 'https' },
    { host: 'coursementor-ai.vercel.app', origin: 'http://coursementor-ai.vercel.app', 'x-forwarded-proto': 'https' },
    { host: 'coursementor-ai.vercel.app', origin: 'https://coursementor-ai.vercel.app', 'sec-fetch-site': 'cross-site', 'x-forwarded-proto': 'https' },
  ];
  for (const headers of cases) assert.throws(() => checkSameOrigin(new Request('https://coursementor-ai.vercel.app/api/admin/model', { headers })), { status: 403 });
});
