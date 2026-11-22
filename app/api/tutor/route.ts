import { provideTutorResponse } from "../../../lib/model-provider.ts";
import { getServerRuntime } from "../../../lib/server-runtime.ts";
import { readTutorRequest, RequestValidationError } from "../../../lib/tutor-validation.ts";
import { HttpError } from "../../../lib/http-utils.ts";

export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };

export async function POST(request: Request): Promise<Response> {
  try {
    const origin = request.headers.get("origin");
    if (origin && origin !== new URL(request.url).origin) {
      return Response.json({ error: "Requests must come from this workspace." }, { status: 403, headers: noStore });
    }
    const input = await readTutorRequest(request);
    const response = await provideTutorResponse(input, getServerRuntime());
    return Response.json(response, { headers: noStore });
  } catch (error) {
    if (error instanceof RequestValidationError || error instanceof HttpError) {
      return Response.json({ error: error.message }, { status: error.status, headers: noStore });
    }
    return Response.json(
      { error: "The tutor could not process this request. Please try again." },
      { status: 500, headers: noStore },
    );
  }
}
