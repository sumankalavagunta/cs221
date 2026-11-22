import { knowledgeService, publishedPolicy } from "../../../../lib/knowledge-service.ts";
import { getServerRuntime } from "../../../../lib/server-runtime.ts";
import { noStore } from "../../../../lib/http-utils.ts";
export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  try {
    const env = getServerRuntime();
    const [status, policy] = await Promise.all([
      knowledgeService(env, "/published/model-status"), publishedPolicy(env),
    ]);
    // Students receive readiness and their course name, never model settings.
    return Response.json({ ready: status.configured === true, courseName: policy.courseName }, { headers: noStore });
  } catch {
    return Response.json({ ready: false, courseName: "Your course" }, { headers: noStore });
  }
}
