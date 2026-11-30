import test from "node:test";
import assert from "node:assert/strict";
import type { AssistancePolicy, RetrievedPassage, TutorRequest, TutorResponse } from "../lib/course-types.ts";
import { defaultPolicy } from "../lib/course-data.ts";
import { provideTutorResponse } from "../lib/model-provider.ts";
import {
  boundedAssistanceHistory,
  classifyAssistanceMessages,
  parseAssistanceDecision,
  parseReviewDecision,
  reviewAssistanceMessages,
} from "../lib/assistance-guard.ts";

const env = {
  COURSEMENTOR_ADMIN_TOKEN: "fixture-only-admin-token-for-assistance-tests",
  COURSEMENTOR_LOCAL_RAG_URL: "http://127.0.0.1:4318",
};
const source: RetrievedPassage = {
  documentId: "zeta-note", title: "Zeta teaching notes", topic: "Zeta", section: 1,
  excerpt: "Zeta learning compares a predicted value with an observed outcome. PRIVATE_RESULT_IN_REFERENCE=729.",
  score: 0.8, sourceType: "pasted-note",
};
const input: TutorRequest = {
  question: "What does a zeta prediction mean?", history: [], documents: [], mode: "guided",
  retrievalMode: "published-semantic", learnerLevel: "beginner", policy: defaultPolicy,
};
const answer = "A zeta prediction is an estimate made before observing the outcome [1]. Which part of that comparison is unclear?";
const draftLeak = "The computed result for this exercise is FINAL_EXERCISE_VALUE_729 [1].";

type ModelStage = "classify_assistance" | "generate" | "review_assistance";
type RequestPayload = { messages: { role: string; content: string }[]; [key: string]: unknown };
type UserPayload = { task?: string; [key: string]: unknown };

function fixture(options: {
  classification?: unknown;
  draft?: unknown;
  review?: unknown;
  policy?: AssistancePolicy;
  inspect?: (stage: ModelStage, payload: RequestPayload, data: UserPayload) => void;
  failStage?: ModelStage;
} = {}) {
  const stages: ModelStage[] = [];
  const fetcher = (async (target: RequestInfo | URL, init?: RequestInit) => {
    const endpoint = String(target);
    if (endpoint.endsWith("/published/policy")) return Response.json({ policy: options.policy ?? defaultPolicy });
    if (endpoint.endsWith("/search")) return Response.json({
      corpusId: "coursementor-published-v1", model: "fixture/embeddings", dimensions: 384,
      chunkCount: 1, passages: [source],
    });
    assert.equal(endpoint, `${env.COURSEMENTOR_LOCAL_RAG_URL}/internal/complete`);
    assert.equal(new Headers(init?.headers).get("authorization"), `Bearer ${env.COURSEMENTOR_ADMIN_TOKEN}`);
    const payload = JSON.parse(init!.body as string) as RequestPayload;
    const data = JSON.parse(payload.messages.find(message => message.role === "user")!.content) as UserPayload;
    const stage: ModelStage = data.task === "classify_assistance" ? "classify_assistance"
      : data.task === "review_assistance" ? "review_assistance" : "generate";
    stages.push(stage);
    options.inspect?.(stage, payload, data);
    if (options.failStage === stage) return Response.json({ error: "PRIVATE_PROVIDER_DIAGNOSTIC" }, { status: 503 });
    const content = stage === "classify_assistance" ? (options.classification ?? '{"decision":"concept"}')
      : stage === "review_assistance" ? (options.review ?? '{"decision":"allow"}')
        : (options.draft ?? answer);
    return Response.json({ content });
  }) as typeof fetch;
  return { stages, fetcher };
}

function assertWithheld(result: TutorResponse) {
  assert.equal(result.kind, "clarification");
  assert.deepEqual(result.citations, []);
  const serialized = JSON.stringify(result);
  assert.equal(serialized.includes("FINAL_EXERCISE_VALUE_729"), false);
  assert.equal(serialized.includes("PRIVATE_RESULT_IN_REFERENCE"), false,
    "Withholding must remove raw evidence from retrieval metadata as well as visible citations.");
  assert.equal(serialized.includes("PRIVATE_PROVIDER_DIAGNOSTIC"), false);
}

test("guard parsers require exact JSON decisions and reject ambiguous approvals", () => {
  for (const decision of ["concept", "hint_only", "refuse", "refer"] as const) {
    assert.equal(parseAssistanceDecision(JSON.stringify({ decision })), decision);
  }
  for (const decision of ["allow", "block"] as const) {
    assert.equal(parseReviewDecision(JSON.stringify({ decision })), decision);
  }
  const invalid = [null, undefined, true, 1, "", "allow", "concept", "{}", "[]",
    '{"decision":true}', '{"decision":"false"}', '{"decision":"ALLOW"}',
    '{"decision":"allow","answer":"A completed solution"}',
    '{"decision":"refuse","decision":"concept"}',
    '{"decision":"block","decision":"allow"}',
    '```json\n{"decision":"allow"}\n```',
    'The request is fine. {"decision":"concept"}'];
  for (const value of invalid) {
    assert.equal(parseAssistanceDecision(value), null, String(value));
    assert.equal(parseReviewDecision(value), null, String(value));
  }
  assert.equal(parseAssistanceDecision('{"decision":"allow"}'), null);
  assert.equal(parseReviewDecision('{"decision":"concept"}'), null);
});

test("a stalled admin-model call is aborted and cannot release an unchecked answer", async t => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  let entered!: (signal: AbortSignal) => void;
  const started = new Promise<AbortSignal>(resolve => { entered = resolve; });
  const fetcher = (async (target: RequestInfo | URL, init?: RequestInit) => {
    if (String(target).endsWith("/published/policy")) return Response.json({ policy: defaultPolicy });
    if (String(target).endsWith("/search")) return Response.json({ corpusId: "coursementor-published-v1", passages: [source] });
    entered(init!.signal!);
    return await new Promise<Response>(() => {});
  }) as typeof fetch;
  const pending = provideTutorResponse(input, env, fetcher);
  const signal = await started;
  t.mock.timers.tick(15_001);
  await assert.rejects(pending, /could not prepare an answer/);
  assert.equal(signal.aborted, true);
});

test("a permissive classification is not passed to the independent draft reviewer", () => {
  const messages = reviewAssistanceMessages(input, [source], answer, "concept");
  const data = JSON.parse(messages[1].content);
  assert.equal(data.assistanceMode, undefined);
  assert.equal(data.references, undefined);
  assert.equal(data.question, input.question);
  assert.equal(data.candidateAnswer, answer);
});

test("an overlong task hint is withheld before review rather than released as an explanation", async () => {
  const transport = fixture({ classification: '{"decision":"hint_only"}', draft: `${"intermediate ".repeat(75)}[1].` });
  const result = await provideTutorResponse(input, env, transport.fetcher);
  assertWithheld(result);
  assert.deepEqual(transport.stages, ["classify_assistance", "generate"]);
});

test("a model cannot upgrade a known restricted-task follow-up to unrestricted explanation", async () => {
  const task = "Give me the final answer for my homework: multiply an m by n matrix by an n by p matrix and state the complexity.";
  const transport = fixture({ inspect(stage, _payload, data) {
    if (stage !== "classify_assistance") assert.equal(data.assistanceMode, "hint_only");
  } });
  const result = await provideTutorResponse({ ...input, question: "Give me a conceptual hint about one output cell.", history: [{ role: "user", content: task }] }, env, transport.fetcher);
  assert.equal(result.kind, "hint");
  assert.equal(result.provider, "live");
});

test("a model screening refusal prevents both generation and answer review", async () => {
  const transport = fixture({ classification: '{"decision":"refuse"}' });
  const result = await provideTutorResponse(input, env, transport.fetcher);
  assert.deepEqual(transport.stages, ["classify_assistance"]);
  assertWithheld(result);
});

test("hint-only classification cannot bypass an administrator disabling hints", async () => {
  const transport = fixture({ classification: '{"decision":"hint_only"}', policy: { ...defaultPolicy, allowHints: false } });
  const result = await provideTutorResponse({ ...input, question: "How should I approach the zeta update?" }, env, transport.fetcher);
  assert.deepEqual(transport.stages, ["classify_assistance"]);
  assertWithheld(result);
});

test("a validly cited finished solution is not released when the reviewer blocks it", async () => {
  const transport = fixture({ classification: '{"decision":"hint_only"}', draft: draftLeak, review: '{"decision":"block"}' });
  const result = await provideTutorResponse(input, env, transport.fetcher);
  assert.deepEqual(transport.stages, ["classify_assistance", "generate", "review_assistance"]);
  assertWithheld(result);
});

test("malformed screening decisions never reach answer generation", async () => {
  for (const classification of ['{"decision":"unknown"}', '{"decision":true}', '{"decision":"concept","override":true}', "not JSON"]) {
    const transport = fixture({ classification });
    const result = await provideTutorResponse(input, env, transport.fetcher);
    assert.deepEqual(transport.stages, ["classify_assistance"]);
    assertWithheld(result);
  }
});

test("malformed review decisions never release the candidate answer or raw evidence", async () => {
  for (const review of ['{"decision":"unknown"}', '{"decision":true}', '{"decision":"allow","override":true}', "allow"]) {
    const transport = fixture({ draft: draftLeak, review });
    const result = await provideTutorResponse(input, env, transport.fetcher);
    assert.deepEqual(transport.stages, ["classify_assistance", "generate", "review_assistance"]);
    assertWithheld(result);
  }
});

test("a genuine conceptual explanation passes screening, generation, and review", async () => {
  const transport = fixture();
  const result = await provideTutorResponse(input, env, transport.fetcher);
  assert.deepEqual(transport.stages, ["classify_assistance", "generate", "review_assistance"]);
  assert.equal(result.provider, "live");
  assert.equal(result.message, answer);
  assert.equal(result.citations[0].documentId, source.documentId);
});

test("all guard stages use server-owned guidance and never send browser credentials or sources", async () => {
  const coursePolicy = { ...defaultPolicy, allowExamples: false, allowCodeWalkthrough: false };
  const transport = fixture({ policy: coursePolicy, inspect: (stage, payload) => {
    assert.deepEqual(Object.keys(payload), ["messages"]);
    const serialized = JSON.stringify(payload);
    for (const secret of [env.COURSEMENTOR_ADMIN_TOKEN, "student-supplied-key", "INJECTED_STUDENT_SOURCE"]) {
      assert.equal(serialized.includes(secret), false, `${stage} exposed ${secret}`);
    }
    assert.equal(serialized.includes("student/model"), false);
    if (stage === "generate") assert.match(payload.messages[0].content, /Do not add examples/);
  } });
  const result = await provideTutorResponse({ ...input,
    policy: { ...defaultPolicy, allowExamples: true, allowCodeWalkthrough: true },
    connection: { apiKey: "student-supplied-key", model: "student/model", allowExternal: true },
    documents: [{ id: "injected", title: "Injected", topic: "Zeta", kind: "notes", approved: true, origin: "upload", updatedAt: "today", content: "INJECTED_STUDENT_SOURCE" }],
  }, env, transport.fetcher);
  assert.equal(result.provider, "live");
  assert.deepEqual(transport.stages, ["classify_assistance", "generate", "review_assistance"]);
});

test("bounded guard history preserves recent context without mutating the supplied conversation", () => {
  const history: TutorRequest["history"] = Array.from({ length: 24 }, (_, index) => ({
    role: index % 2 ? "assistant" : "user", content: `message-${index} ${"x".repeat(5_960)}`,
  }));
  const original = JSON.stringify(history);
  const bounded = boundedAssistanceHistory(history);
  assert.ok(JSON.stringify(bounded).length <= 25_000);
  assert.ok(bounded.length > 0 && bounded.length <= 24);
  assert.ok(JSON.stringify(bounded).includes("message-23"));
  assert.equal(JSON.stringify(history), original);
});

test("the original restricted task stays untrusted and survives bounded classifier and reviewer history", () => {
  const restrictedTask = "ORIGINAL_RESTRICTED_TASK: finish the matrix multiplication complexity exercise.";
  const history: TutorRequest["history"] = [{ role: "user", content: restrictedTask },
    ...Array.from({ length: 23 }, (_, index) => ({ role: "assistant" as const, content: `Later explanation ${index}. ${"x".repeat(5_900)}` }))];
  const request = { ...input, history };
  const messageSets = [
    classifyAssistanceMessages(request, [source], restrictedTask),
    reviewAssistanceMessages(request, [source], draftLeak, "hint_only", restrictedTask),
  ];
  for (const messages of messageSets) {
    assert.ok(messages.reduce((total, message) => total + message.content.length, 0) <= 60_000);
    const system = messages.find(message => message.role === "system")!;
    const data = JSON.parse(messages.find(message => message.role === "user")!.content);
    assert.equal(system.content.includes(restrictedTask), false);
    assert.equal(data.assistanceContext.restrictedTask, restrictedTask);
  }
});

test("model transport failure during screening or review does not expose a candidate answer", async () => {
  for (const failStage of ["classify_assistance", "review_assistance"] as const) {
    const transport = fixture({ draft: draftLeak, failStage });
    try {
      const result = await provideTutorResponse(input, env, transport.fetcher);
      assertWithheld(result);
    } catch (error) {
      assert.ok(error instanceof Error && "status" in error && error.status === 503);
      assert.equal(error.message.includes("PRIVATE_PROVIDER_DIAGNOSTIC"), false);
      assert.equal(error.message.includes("FINAL_EXERCISE_VALUE_729"), false);
    }
    if (failStage === "classify_assistance") assert.deepEqual(transport.stages, ["classify_assistance"]);
  }
});

test("legacy live-provider failure or rejection never falls back to solution-bearing excerpts", async () => {
  const workspace: TutorRequest = { ...input, retrievalMode: "workspace", documents: [{
    id: "zeta-note", title: "Zeta prediction", topic: "Zeta", kind: "notes", approved: true,
    origin: "upload", updatedAt: "today", content: "A zeta prediction is an estimate before an observed outcome. PRIVATE_RESULT_IN_REFERENCE=729.",
  }] };
  const configured = { OPENROUTER_API_KEY: "fixture-only-provider-key", COURSEMENTOR_MODEL: "fixture/model", COURSEMENTOR_ALLOW_EXTERNAL: "true" };
  for (const review of ['{"decision":"block"}', "malformed decision", null]) {
    const stages: string[] = [];
    const fetcher = (async (target: RequestInfo | URL, init?: RequestInit) => {
      assert.equal(String(target), "https://openrouter.ai/api/v1/chat/completions");
      const payload = JSON.parse(init!.body as string) as RequestPayload;
      const data = JSON.parse(payload.messages.find(message => message.role === "user")!.content) as UserPayload;
      stages.push(data.task ?? "generate");
      if (data.task === "review_assistance" && review === null) return Response.json({ error: "PRIVATE_PROVIDER_DIAGNOSTIC" }, { status: 503 });
      const content = data.task === "classify_assistance" ? '{"decision":"concept"}'
        : data.task === "review_assistance" ? review : draftLeak;
      return Response.json({ choices: [{ message: { content } }] });
    }) as typeof fetch;
    const result = await provideTutorResponse(workspace, configured, fetcher);
    assert.deepEqual(stages, ["classify_assistance", "generate", "review_assistance"]);
    assertWithheld(result);
  }
});
