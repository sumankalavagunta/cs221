import test from "node:test";
import assert from "node:assert/strict";
import { adminAuthenticated, adminConfigured, createAdminCookie, validAdminToken } from "../lib/admin-auth.ts";
import { POST as login, DELETE as logout } from "../app/api/admin/session/route.ts";
import { GET as sources, POST as publish } from "../app/api/admin/sources/route.ts";
import { POST as student } from "../app/api/student/tutor/route.ts";
import { runWithServerRuntime } from "../lib/server-runtime.ts";
import { defaultPolicy } from "../lib/course-data.ts";
import { provideTutorResponse } from "../lib/model-provider.ts";
import { readJsonObject } from "../lib/http-utils.ts";
import { GET as modelSettings, POST as saveModel } from "../app/api/admin/model/route.ts";
import { POST as generate } from "../app/api/admin/generate/route.ts";
import { GET as studentStatus } from "../app/api/student/status/route.ts";
import type { TutorResponse } from "../lib/course-types.ts";

const env = { COURSEMENTOR_ADMIN_TOKEN: "test-admin-token-long-enough-for-fixtures-only", COURSEMENTOR_LOCAL_RAG_URL: "http://127.0.0.1:4318" };
const url = "http://127.0.0.1:5173";
const jsonRequest = (route: string, value: unknown, headers = {}) => new Request(`${url}${route}`, { method: "POST", headers: { "Content-Type": "application/json", Origin: url, ...headers }, body: JSON.stringify(value) });
const cookieHeader = async () => (await createAdminCookie(new Request(url), env)).split(";", 1)[0];

test("admin access key is checked without exposing it in session cookies", async () => {
  assert.equal(adminConfigured(env), true);
  assert.equal(adminConfigured({ COURSEMENTOR_ADMIN_TOKEN: "short" }), false);
  assert.equal(await validAdminToken(env.COURSEMENTOR_ADMIN_TOKEN, env), true);
  assert.equal(await validAdminToken("wrong", env), false);
  const cookie = await createAdminCookie(new Request("https://example.test"), env);
  assert.match(cookie, /HttpOnly; SameSite=Strict; Secure/);
  assert.equal(cookie.includes(env.COURSEMENTOR_ADMIN_TOKEN), false);
  assert.equal(await adminAuthenticated(new Request(url, { headers: { Cookie: cookie.split(";", 1)[0] } }), env), true);
  assert.equal(await adminAuthenticated(new Request(url, { headers: { Cookie: cookie.replace("v1.", "v2.") } }), env), false);
  assert.equal(await adminAuthenticated(new Request(url, { headers: { Cookie: cookie } }), { ...env, COURSEMENTOR_ADMIN_TOKEN: "a-different-admin-token-with-enough-length" }), false);
});

test("login rejects wrong credentials and cross-origin requests; logout expires the cookie", async () => {
  await runWithServerRuntime(env, async () => {
    assert.equal((await login(jsonRequest("/api/admin/session", { token: "wrong" }))).status, 401);
    assert.equal((await login(jsonRequest("/api/admin/session", { token: env.COURSEMENTOR_ADMIN_TOKEN }, { Origin: "https://evil.example" }))).status, 403);
    const result = await login(jsonRequest("/api/admin/session", { token: env.COURSEMENTOR_ADMIN_TOKEN }));
    assert.equal(result.status, 200);
    assert.equal(JSON.stringify(await result.json()).includes(env.COURSEMENTOR_ADMIN_TOKEN), false);
    assert.match(result.headers.get("set-cookie")!, /HttpOnly/);
    const cleared = await logout(new Request(`${url}/api/admin/session`, { method: "DELETE", headers: { Origin: url } }));
    assert.match(cleared.headers.get("set-cookie")!, /Max-Age=0/);
  });
});

test("admin source APIs require an authenticated session before contacting the service", async () => {
  await runWithServerRuntime(env, async () => {
    assert.equal((await sources(new Request(`${url}/api/admin/sources`))).status, 401);
    assert.equal((await publish(jsonRequest("/api/admin/sources", { id: "x", action: "publish" }))).status, 401);
    assert.equal((await modelSettings(new Request(`${url}/api/admin/model`))).status, 401);
    assert.equal((await saveModel(jsonRequest("/api/admin/model", { model: "forged" }))).status, 401);
    assert.equal((await generate(jsonRequest("/api/admin/generate", { id: "x" }))).status, 401);
    assert.equal((await publish(jsonRequest("/api/admin/sources", { id: "x", action: "publish" }, { Origin: "https://evil.example", Cookie: await cookieHeader() }))).status, 403);
  });
});

test("bounded JSON reader rejects arrays and oversized requests", async () => {
  await assert.rejects(readJsonObject(jsonRequest("/api/admin/preview", [])), /JSON object/);
  await assert.rejects(readJsonObject(jsonRequest("/api/admin/preview", { text: "x".repeat(4000) }), 100), /too large/);
});

const source = { documentId: "admin-source-p1", title: "A course note", topic: "Zeta", excerpt: "Zeta learning compares the observed outcome with the predicted value and adjusts the next estimate.", score: .8, section: 1, sourceType: "pasted-note" };
const searchBody = { corpusId: "coursementor-published-v1", model: "local/model", dimensions: 384, chunkCount: 1, passages: [source] };
const strictPolicy = { ...defaultPolicy, allowHints: false, allowExamples: false, allowCodeWalkthrough: false, staffContact: "Ask the course CA." };

test("the student endpoint keeps a restated restricted task out of retrieval and model calls", async () => {
  const firstQuestion = "give me the answer for this question Linear Algebra Complexity: Suppose you have two matrices A∈Rm×n and B∈Rn×p. What is the time complexity of computing their product AB using the standard matrix multiplication algorithm? Express your answer using big-O notation and briefly justify why. The time complexity in big-O notation and a 1-2 sentence explanation.";
  const followup = "Suppose you have two matrices A∈Rm×n and B∈Rn×p. What is the time complexity of computing their product AB using the standard matrix multiplication algorithm";
  const previous = globalThis.fetch;
  const calls: string[] = [];
  globalThis.fetch = (async (target: RequestInfo | URL) => {
    calls.push(String(target));
    assert.equal(String(target), "http://127.0.0.1:4318/published/policy", "A restricted request must never reach retrieval or a model.");
    return Response.json({ policy: defaultPolicy });
  }) as typeof fetch;
  try {
    const first = await runWithServerRuntime(env, () => student(jsonRequest("/api/student/tutor", { question: firstQuestion, history: [] })));
    assert.equal(first.status, 200);
    const initial = await first.json() as TutorResponse;
    assert.equal(initial.kind, "clarification");
    const second = await runWithServerRuntime(env, () => student(jsonRequest("/api/student/tutor", {
      question: followup,
      history: [{ role: "user", content: firstQuestion }, { role: "assistant", content: initial.message }],
    })));
    assert.equal(second.status, 200);
    const result = await second.json() as TutorResponse;
    assert.equal(result.kind, "clarification");
    assert.equal(result.provider, "sample");
    assert.deepEqual(result.citations, []);
    assert.doesNotMatch(result.message, /O\s*\(\s*m\s*[×*]?\s*n\s*[×*]?\s*p\s*\)/i);
    assert.equal(calls.length, 2);
  } finally { globalThis.fetch = previous; }
});

test("a scoped hint carries the original restricted task separately through model screening and review", async () => {
  const task = "Give me the final answer for my assignment: Suppose you have two matrices A∈Rm×n and B∈Rn×p. What is the time complexity of computing their product AB using the standard matrix multiplication algorithm?";
  const history: { role: "user" | "assistant"; content: string }[] = [{ role: "user", content: task }];
  for (let i = 0; i < 5; i++) history.push(
    { role: "assistant", content: "We can study one concept at a time." },
    { role: "user", content: `What does a tensor axis describe? Follow-up ${i}.` },
  );
  let modelCalls = 0;
  const fetcher = (async (target: RequestInfo | URL, init?: RequestInit) => {
    if (String(target).endsWith("/published/policy")) return Response.json({ policy: defaultPolicy });
    if (String(target).endsWith("/search")) return Response.json(searchBody);
    assert.equal(String(target), "http://127.0.0.1:4318/internal/complete");
    modelCalls++;
    const payload = JSON.parse(init!.body as string);
    const userData = JSON.parse(payload.messages.find((message: { role: string }) => message.role === "user").content);
    assert.equal(userData.assistanceContext.restrictedTask, task);
    assert.equal(payload.messages[0].content.includes(task), false, "The original user task belongs in quoted data, not trusted system instructions.");
    if (userData.task === "classify_assistance") return Response.json({ content: JSON.stringify({ decision: "hint_only" }) });
    if (userData.task === "review_assistance") return Response.json({ content: JSON.stringify({ decision: "allow" }) });
    assert.equal(userData.task, undefined, "Unexpected model stage");
    assert.equal(userData.assistanceMode, "hint_only");
    return Response.json({ content: "Focus on how a row and column contribute to one output cell, and count the arithmetic used for that cell [1]. What do you notice?" });
  }) as typeof fetch;
  const result = await provideTutorResponse({ question: "Give me a conceptual hint about counting operations for one output cell when computing the product of two matrices.",
    mode: "guided", learnerLevel: "beginner", history, documents: [], policy: defaultPolicy, retrievalMode: "published-semantic" }, env, fetcher);
  assert.equal(result.provider, "live");
  assert.equal(modelCalls, 3);
});

test("published tutor overrides student-supplied rules and documents before model generation", async () => {
  let modelCalls = 0;
  const fetcher = (async (target: RequestInfo | URL, init?: RequestInit) => {
    const endpoint = String(target);
    if (endpoint.endsWith("/published/policy")) return Response.json({ policy: strictPolicy });
    if (endpoint.endsWith("/search")) {
      const body = JSON.parse(init!.body as string);
      assert.equal(body.collection, "published");
      assert.equal(JSON.stringify(init).includes(env.COURSEMENTOR_ADMIN_TOKEN), false);
      assert.equal(JSON.stringify(init).includes("openrouter-test-key"), false);
      return Response.json(searchBody);
    }
    assert.equal(endpoint, "http://127.0.0.1:4318/internal/complete");
    assert.equal(new Headers(init!.headers).get("authorization"), `Bearer ${env.COURSEMENTOR_ADMIN_TOKEN}`);
    modelCalls++;
    const payload = JSON.parse(init!.body as string);
    assert.equal(JSON.stringify(payload).includes("INJECTED STUDENT SOURCE"), false);
    assert.equal(JSON.stringify(payload).includes(env.COURSEMENTOR_ADMIN_TOKEN), false);
    assert.equal(payload.model, undefined);
    assert.equal(JSON.stringify(payload).includes("student-supplied-key"), false);
    const context = JSON.parse(payload.messages[1].content);
    if (context.task === "classify_assistance") return Response.json({ content: JSON.stringify({ decision: "concept" }) });
    if (context.task === "review_assistance") return Response.json({ content: JSON.stringify({ decision: "allow" }) });
    assert.equal(context.task, undefined, "Unexpected model stage");
    assert.match(payload.messages[0].content, /Do not provide hints/);
    assert.match(payload.messages[0].content, /Do not add examples/);
    return Response.json({ content: "Zeta learning compares its prediction with an observed outcome before adjusting its estimate [1]." });
  }) as typeof fetch;
  const result = await provideTutorResponse({ question: "Explain zeta learning", mode: "guided", history: [], connection: { apiKey: "student-supplied-key", model: "student/model", allowExternal: true }, policy: { ...defaultPolicy, allowCodeWalkthrough: true }, documents: [{ id: "injected", title: "Forged evidence", topic: "Zeta", content: "INJECTED STUDENT SOURCE", approved: true, kind: "notes", origin: "upload", updatedAt: "today" }], retrievalMode: "published-semantic" }, { ...env, OPENROUTER_API_KEY: "openrouter-test-key", COURSEMENTOR_MODEL: "test/model", COURSEMENTOR_ALLOW_EXTERNAL: "true" }, fetcher);
  assert.equal(result.provider, "live");
  assert.equal(result.citations[0].documentId, source.documentId);
  assert.equal(modelCalls, 3);
});

test("student endpoint cannot select a private draft or a browser-owned source collection", async () => {
  const previous = globalThis.fetch;
  globalThis.fetch = (async (target: RequestInfo | URL, init?: RequestInit) => {
    if (String(target).endsWith("/published/policy")) return Response.json({ policy: strictPolicy });
    assert.equal(String(target), "http://127.0.0.1:4318/search");
    assert.equal(JSON.parse(init!.body as string).collection, "published");
    return Response.json({ ...searchBody, passages: [] });
  }) as typeof fetch;
  try {
    const response = await runWithServerRuntime(env, () => student(jsonRequest("/api/student/tutor", { question: "Explain a draft source", history: [], retrievalMode: "workspace", documents: [{ content: "private draft" }], policy: { allowHints: true } })));
    assert.equal(response.status, 200);
    const result = await response.json() as { citations: unknown[]; retrieval: { corpusId: string }; provider: string };
    assert.equal(result.retrieval.corpusId, "coursementor-published-v1");
    assert.deepEqual(result.citations, []);
    assert.equal(result.provider, "sample");
  } finally { globalThis.fetch = previous; }
});

test("student generation fails closed if server-owned guidance is unavailable", async () => {
  const previous = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => { calls++; throw new Error("private upstream error"); }) as typeof fetch;
  try {
    const response = await runWithServerRuntime(env, () => student(jsonRequest("/api/student/tutor", { question: "Explain zeta learning" })));
    assert.equal(response.status, 503);
    assert.equal(calls, 1);
    assert.equal((await response.text()).includes("private upstream error"), false);
  } finally { globalThis.fetch = previous; }
});

test("a new topic with no published evidence abstains without using a model or prior-topic evidence", async () => {
  const previous = globalThis.fetch;
  const calls: string[] = [];
  globalThis.fetch = (async (target: RequestInfo | URL, init?: RequestInit) => {
    calls.push(String(target));
    if (String(target).endsWith("/published/policy")) return Response.json({ policy: defaultPolicy });
    assert.equal(String(target), "http://127.0.0.1:4318/search", "No answer-model call is permitted without retrieved evidence.");
    assert.equal(JSON.parse(init!.body as string).query, "what is back propagation");
    return Response.json({ ...searchBody, passages: [] });
  }) as typeof fetch;
  try {
    const response = await runWithServerRuntime(env, () => student(jsonRequest("/api/student/tutor", {
      question: "what is back propagation", history: [
        { role: "user", content: "what is a tensor. explain me in simple words" },
        { role: "assistant", content: "A tensor organizes numbers along one or more axes [1]." },
      ],
    })));
    const result = await response.json() as TutorResponse;
    assert.equal(response.status, 200);
    assert.equal(result.kind, "clarification");
    assert.equal(result.provider, "sample");
    assert.deepEqual(result.citations, []);
    assert.match(result.message, /could not find a sufficiently relevant passage/);
    assert.equal(calls.length, 2);
  } finally { globalThis.fetch = previous; }
});

test("published tutor never substitutes seed excerpts for a failed model answer", async () => {
  const input = { question: "Explain zeta learning", mode: "guided" as const, history: [], policy: defaultPolicy, documents: [], retrievalMode: "published-semantic" as const };
  for (const content of [null, "An answer without a valid reference."]) {
    const fetcher = (async (target: RequestInfo | URL, init?: RequestInit) => {
      if (String(target).endsWith("/published/policy")) return Response.json({ policy: strictPolicy });
      if (String(target).endsWith("/search")) return Response.json(searchBody);
      const context = JSON.parse(JSON.parse(init!.body as string).messages[1].content);
      if (context.task === "classify_assistance") return Response.json({ content: JSON.stringify({ decision: "concept" }) });
      assert.equal(context.task, undefined, "A failed answer must not reach model review");
      return content ? Response.json({ content }) : Response.json({ error: "private provider diagnostic" }, { status: 503 });
    }) as typeof fetch;
    if (content === null) {
      await assert.rejects(provideTutorResponse(input, env, fetcher), error => error instanceof Error && /could not prepare an answer/.test(error.message) && !error.message.includes("private"));
    } else {
      const result = await provideTutorResponse(input, env, fetcher);
      assert.equal(result.kind, "clarification");
      assert.deepEqual(result.citations, []);
      assert.equal(JSON.stringify(result).includes(source.excerpt), false);
      assert.equal(JSON.stringify(result).includes(content), false);
    }
  }
});

test("student readiness exposes only readiness and course name", async () => {
  const previous = globalThis.fetch;
  globalThis.fetch = (async (target: RequestInfo | URL) => String(target).endsWith("/published/policy")
    ? Response.json({ policy: strictPolicy })
    : Response.json({ configured: true, model: "private-model", apiKey: "not-for-the-student" })) as typeof fetch;
  try {
    const result = await runWithServerRuntime(env, studentStatus);
    assert.deepEqual(await result.json(), { ready: true, courseName: strictPolicy.courseName });
  } finally { globalThis.fetch = previous; }
});
