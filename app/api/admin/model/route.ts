import { adminRoute } from "../../../../lib/admin-route.ts";
export const dynamic = "force-dynamic";
export const GET = (request: Request) => adminRoute(request, "/admin/model");
export const POST = (request: Request) => adminRoute(request, "/admin/model");
