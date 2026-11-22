import { provideTutorResponse } from "../../../../lib/model-provider.ts";
import { getServerRuntime } from "../../../../lib/server-runtime.ts";
import { validateTutorInput, RequestValidationError } from "../../../../lib/tutor-validation.ts";
import { defaultPolicy } from "../../../../lib/course-data.ts";
import { checkSameOrigin, readJsonObject, errorResponse, noStore } from "../../../../lib/http-utils.ts";
export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  try {
    checkSameOrigin(request);
    const value = await readJsonObject(request);
    // Source selection and guidance are owned by the server. Client versions
    // are ignored here; provideTutorResponse loads the published admin policy.
    const input = validateTutorInput({ ...value, mode: "guided", learnerLevel: "beginner", history: value.history ?? [], connection: undefined, documents: [], policy: defaultPolicy, retrievalMode: "published-semantic" });
    return Response.json(await provideTutorResponse(input, getServerRuntime()), { headers: noStore });
  } catch (error) {
    if (error instanceof RequestValidationError) return Response.json({ error: error.message }, { status: error.status, headers: noStore });
    // Operational details and provider configuration belong in the admin view.
    if (error instanceof Error && "status" in error && Number(error.status) >= 500) {
      return Response.json({ error: "Your course tutor is temporarily unavailable. Please try again shortly or contact your course administrator." }, { status: 503, headers: noStore });
    }
    return errorResponse(error);
  }
}
