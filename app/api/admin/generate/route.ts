import { adminRoute } from "../../../../lib/admin-route.ts";
export const dynamic = "force-dynamic";
export const POST = (request: Request) => adminRoute(request, "/admin/generate");
