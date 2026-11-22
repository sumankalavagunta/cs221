import { getServerRuntime } from "../../../../lib/server-runtime.ts";
import { adminAuthenticated, adminConfigured, validAdminToken, createAdminCookie, clearAdminCookie } from "../../../../lib/admin-auth.ts";
import { checkSameOrigin, readJsonObject, noStore, errorResponse, HttpError } from "../../../../lib/http-utils.ts";

export const dynamic = "force-dynamic";
let failures = 0;
let windowStart = 0;

export async function GET(request: Request): Promise<Response> {
  const env = getServerRuntime();
  return Response.json({ configured: adminConfigured(env), authenticated: await adminAuthenticated(request, env) }, { headers: noStore });
}

export async function POST(request: Request): Promise<Response> {
  try {
    checkSameOrigin(request);
    const env = getServerRuntime();
    if (!adminConfigured(env)) throw new HttpError("Admin access is not configured. Start the application with npm run demo.", 503);
    if (Date.now() - windowStart > 60_000) { windowStart = Date.now(); failures = 0; }
    if (failures >= 10) throw new HttpError("Too many sign-in attempts. Wait one minute and retry.", 429);
    const body = await readJsonObject(request, 4_000);
    if (!await validAdminToken(body.token, env)) { failures++; throw new HttpError("The admin access key is incorrect.", 401); }
    failures = 0;
    return Response.json({ configured: true, authenticated: true }, { headers: { ...noStore, "Set-Cookie": await createAdminCookie(request, env) } });
  } catch (error) { return errorResponse(error); }
}

export async function DELETE(request: Request): Promise<Response> {
  try {
    checkSameOrigin(request);
    return Response.json({ authenticated: false }, { headers: { ...noStore, "Set-Cookie": clearAdminCookie(request) } });
  } catch (error) { return errorResponse(error); }
}
