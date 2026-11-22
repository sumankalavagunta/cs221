import type { ServerRuntime } from "./server-runtime.ts";
import { HttpError } from "./http-utils.ts";

const COOKIE = "coursementor_admin";
const MAX_AGE = 4 * 60 * 60;
const encoder = new TextEncoder();
const hex = (bytes: ArrayBuffer) => [...new Uint8Array(bytes)].map(byte => byte.toString(16).padStart(2, "0")).join("");

export function adminConfigured(env: ServerRuntime) {
  return typeof env.COURSEMENTOR_ADMIN_TOKEN === "string" && env.COURSEMENTOR_ADMIN_TOKEN.length >= 24
    && env.COURSEMENTOR_ADMIN_TOKEN.length <= 512 && !/\s/.test(env.COURSEMENTOR_ADMIN_TOKEN);
}

async function signingKey(env: ServerRuntime) {
  return crypto.subtle.importKey("raw", encoder.encode(env.COURSEMENTOR_ADMIN_TOKEN!), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

export async function validAdminToken(value: unknown, env: ServerRuntime): Promise<boolean> {
  if (!adminConfigured(env) || typeof value !== "string" || value.length > 1024) return false;
  const digests = await Promise.all([value, env.COURSEMENTOR_ADMIN_TOKEN!].map(text => crypto.subtle.digest("SHA-256", encoder.encode(text))));
  const a = new Uint8Array(digests[0]), b = new Uint8Array(digests[1]);
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a[i] ^ b[i];
  return difference === 0;
}

export async function adminAuthenticated(request: Request, env: ServerRuntime): Promise<boolean> {
  if (!adminConfigured(env)) return false;
  const cookie = request.headers.get("cookie")?.split(";").map(part => part.trim()).find(part => part.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
  if (!cookie || cookie.length > 250) return false;
  const match = cookie.match(/^(v1\.(\d{10})\.[a-f0-9-]{36})\.([a-f0-9]{64})$/);
  if (!match) return false;
  const now = Math.floor(Date.now() / 1000), expires = Number(match[2]);
  if (expires <= now || expires > now + MAX_AGE) return false;
  const signature = new Uint8Array(match[3].match(/.{2}/g)!.map(byte => parseInt(byte, 16)));
  return crypto.subtle.verify("HMAC", await signingKey(env), signature, encoder.encode(match[1]));
}

function cookieFlags(request: Request) {
  return `Path=/; HttpOnly; SameSite=Strict${new URL(request.url).protocol === "https:" ? "; Secure" : ""}`;
}

export async function createAdminCookie(request: Request, env: ServerRuntime) {
  const value = `v1.${Math.floor(Date.now() / 1000) + MAX_AGE}.${crypto.randomUUID()}`;
  const signature = hex(await crypto.subtle.sign("HMAC", await signingKey(env), encoder.encode(value)));
  return `${COOKIE}=${value}.${signature}; Max-Age=${MAX_AGE}; ${cookieFlags(request)}`;
}

export function clearAdminCookie(request: Request) {
  return `${COOKIE}=; Max-Age=0; ${cookieFlags(request)}`;
}

export async function requireAdmin(request: Request, env: ServerRuntime) {
  if (!adminConfigured(env)) throw new HttpError("Admin access is not configured. Start the application with npm run demo.", 503);
  if (!await adminAuthenticated(request, env)) throw new HttpError("Sign in as an admin to manage the knowledge base.", 401);
}
