import { createHash, timingSafeEqual } from 'node:crypto';

export function adminConfigured(token) { return typeof token === 'string' && token.length >= 24 && token.length <= 512 && !/\s/.test(token); }
export function authorizedAdmin(headers, token) {
  if (!adminConfigured(token) || typeof headers.authorization !== 'string' || headers.authorization.length > 600) return false;
  const supplied = headers.authorization.startsWith('Bearer ') ? headers.authorization.slice(7) : '';
  const digest = (value) => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(supplied), digest(token));
}
