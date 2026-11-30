import type {
  CourseDocument,
  RetrievedPassage,
  TutorRequest,
  TutorResponse,
} from "./course-types";

const STOP_WORDS = new Set(
  "a about again an and another approach are as at be been but by can concept conceptual confused could did different do does example explain explanation find for from give had has have help hint hints how i if in into is it its just learn like me mean means more my need now of on or our please say should show simpler so some still stuck tell than that the their them there these they this through to try understand us use using want was we were what when where which who why will with would you your".split(" "),
);

function tokens(text: string): string[] {
  const normalized = text
    .toLowerCase()
    .replace(/\ba\s*\*/g, " astar ")
    .replace(/\ba[- ]star\b/g, " astar ")
    .replace(/uniform[- ]cost/g, " uniformcost ")
    .replace(/q[- ]learning/g, " qlearning ")
    .replace(/bayes(?:ian|'s)?/g, " bayes ");
  return [...new Set((normalized.match(/[a-z][a-z0-9]+/g) ?? [])
    .map((word) => word === "policies" ? "policy" : word.length > 4 && word.endsWith("s") ? word.slice(0, -1) : word)
    .filter((word) => !STOP_WORDS.has(word)))];
}

function paragraphs(content: string): string[] {
  return content.split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
    .flatMap((paragraph) => {
      // Bound excerpts from long uploads while retaining the original text.
      const pieces: string[] = [];
      let remaining = paragraph;
      while (remaining.length > 900) {
        const boundary = remaining.lastIndexOf(" ", 900);
        const end = boundary > 300 ? boundary : 900;
        pieces.push(remaining.slice(0, end));
        remaining = remaining.slice(end).trimStart();
      }
      if (remaining) pieces.push(remaining);
      return pieces;
    });
}

/** Lexical paragraph retrieval over approved documents only; no text is executed. */
export function retrievePassages(question: string, documents: CourseDocument[]): RetrievedPassage[] {
  const query = tokens(question);
  if (!query.length) return [];
  const chunks = documents.filter((document) => document.approved).flatMap((document) =>
    paragraphs(document.content).map((excerpt, index) => ({
      document,
      excerpt,
      section: index + 1,
      terms: new Set(tokens(excerpt)),
      titleTerms: new Set(tokens(`${document.title} ${document.topic}`)),
    })),
  );
  const frequency = new Map(query.map((term) => [term, chunks.filter((chunk) => chunk.terms.has(term)).length]));
  return chunks.flatMap((chunk) => {
    const matched = query.filter((term) => chunk.terms.has(term));
    const coverage = matched.length / query.length;
    if (!matched.length || coverage < 0.4) return [];
    const lexical = matched.reduce((score, term) =>
      score + Math.log(1 + chunks.length / (1 + (frequency.get(term) ?? 0))) * (chunk.titleTerms.has(term) ? 1.35 : 1), 0);
    const score = Math.round((lexical * coverage) * 100) / 100;
    return [{ documentId: chunk.document.id, title: chunk.document.title, topic: chunk.document.topic, excerpt: chunk.excerpt, section: chunk.section, score }];
  }).sort((a, b) => b.score - a.score || a.documentId.localeCompare(b.documentId) || a.section - b.section).slice(0, 3);
}

const POLICY_NOTICE = "Prototype checks reduce risk but do not guarantee academic-integrity compliance. Follow your instructor's rules and verify important answers with course staff.";
const SAMPLE_NOTICE = "Sample mode uses approved excerpts and prepared prompts; it does not generate a new answer.";

function response(
  request: TutorRequest,
  message: string,
  kind: TutorResponse["kind"],
  citations: RetrievedPassage[] = [],
  suggestions: string[] = [],
): TutorResponse {
  return {
    id: globalThis.crypto?.randomUUID?.() ?? `response-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    message,
    kind,
    citations,
    suggestions,
    provider: "sample",
    policyNotice: `${SAMPLE_NOTICE} ${POLICY_NOTICE}`,
    latencyMs: 0,
    trace: [
      { label: "Check request against assistance rules", status: "complete" },
      { label: "Retrieve approved passages", status: citations.length ? "complete" : "skipped" },
      { label: "Choose a teaching strategy", status: request.mode === "guided" && kind !== "referral" ? "complete" : "skipped" },
      { label: "Attach sources and prototype limitations", status: "complete" },
    ],
  };
}

export interface RequestEvaluation {
  allowed: boolean;
  reason: "course_rules" | "restricted_solution" | "instruction_override" | null;
  response: TutorResponse | null;
  /** Earlier restricted user task, supplied to the model as untrusted context. */
  restrictedTask?: string;
}

const GRADED_WORDS = /\b(?:assignment|homework|problem set|pset|graded|quiz|exam|midterm|submission|autograder)\b/i;
const TASK_STOP_WORDS = new Set("answer solution result write provide return output generate send show need full complete final exact entire suppose given let two following question problem task homework assignment graded practice ungraded exercise standard algorithm express notation briefly justify sentence explanation".split(" "));

function normalizeAssistanceText(text: string): string {
  return text.normalize("NFKC").replace(/[\u200b-\u200d\ufeff]/g, "")
    .replace(/[\u2018\u2019]/g, "'").replace(/[\u00d7\u2715]/g, " x ");
}

/** Remove only a negated deliverable, never the rest of the request. */
function positiveRequestText(text: string): string {
  return normalizeAssistanceText(text).replace(
    /\b(?:without|do not|don't|avoid)\s+(?:(?:giving|give|revealing|reveal|providing|provide|showing|show|writing|write)\s+)?(?:(?:me|us)\s+)?(?:(?:the|an?|any|full|complete|final|exact|entire|finished)\s+)*(?:answers?|solutions?|results?|proofs?|code|implementations?)\b/gi,
    " ",
  );
}

function taskCommand(question: string): boolean {
  for (const match of question.matchAll(/\b(?:prove|implement|compute|calculate|determine|derive|evaluate|solve)\b/gi)) {
    // "Explain how to compute" asks about a process. A new clause such as
    // "then compute the result" is a separate request even after a hint.
    const prefix = question.slice(0, match.index).split(/[.!?;:\n,]|\b(?:then|and|but)\b/i).at(-1) ?? "";
    if (/\b(?:how|why|hints?|conceptual|explain|describe|discuss|clarif(?:y|ication)|understand|meaning|definition|what (?:does|do)|what (?:is|are) (?:needed|required))\b/i.test(prefix)) continue;
    // A student's description of their own attempt is not an imperative to
    // finish it. The remaining question can still contain a separate command.
    if (/\b(?:i|we)\s+(?:(?:need|want|have|plan|try|am trying|are trying)\s+to\s*)?$/i.test(prefix)
      || /\b(?:i|we)\s+(?:first|usually|already|normally|often)\s*$/i.test(prefix)) continue;
    return true;
  }
  return false;
}

function deliverableRequest(rawQuestion: string): boolean {
  const question = positiveRequestText(rawQuestion);
  const direct = /\b(?:write|provide|give|return|output|generate|send|show|need)\b.{0,65}\b(?:solutions?|answers?|code|implementation|proof)\b|\b(?:what is|what's)\s+(?:the |an? )?(?:solution|answer)\b|\b(?:full|complete|final|exact|entire)\s+(?:solutions?|answers?|results?|code|implementation|proof)\b/i.test(question);
  const completion = /\b(?:solve|complete|finish|do|answer)\b.{0,50}\b(?:assignment|homework|problem set|pset|problem|quiz|exam|questions?)\b|\b(?:do it|solve it|finish it|answer it)\s*(?:for me)?[.!?]*$/i.test(question);
  const command = taskCommand(question);
  const outcome = /\b(?:what (?:is|are)|what's|how (?:many|much))\b.{0,90}\b(?:complexity|running time|operations?|result|value|probability|path|cost|answer|solution)\b/i.test(question);
  const posedTask = /\b(?:given|suppose|let|consider)\b/i.test(question)
    && (/[=\u2208]/.test(question) || /\b\d+(?:\.\d+)?\b/.test(question)
      || /[a-z0-9]\s*(?:by|x)\s*[a-z0-9]/i.test(question));
  const mixedOutcome = /\b(?:then|and|also|but)\b.{0,45}\b(?:what (?:is|are)|what's|how (?:many|much))\b/i.test(question) && outcome;
  const hintOnly = /\b(?:hints?|conceptual|clarif(?:y|ication)|starting point|first step)\b/i.test(question)
    && !direct && !command && !mixedOutcome;
  return direct || command || (completion || posedTask && outcome) && !hintOnly;
}

function taskTerms(text: string): string[] {
  return tokens(normalizeAssistanceText(text).replace(/\bmatrices\b/gi, "matrix")
    .replace(/\b(?:multiplication|multiplying|multiplied)\b/gi, "multiply")
    .replace(/\brunning[- ]time\b/gi, "time complexity"))
    .filter(term => !TASK_STOP_WORDS.has(term));
}

/** A bounded heuristic for task continuity, not semantic compliance verification. */
function restrictedTaskContext(request: TutorRequest): { task?: string; restatement: boolean } {
  const courseScoped = request.retrievalMode === "published-semantic" || Boolean(request.retrievalMode?.startsWith("mountaincar-"));
  let graded = courseScoped;
  const candidates: string[] = [];
  for (const item of request.history.slice(-24)) {
    if (item.role !== "user") continue;
    graded ||= GRADED_WORDS.test(normalizeAssistanceText(item.content));
    if (graded && deliverableRequest(item.content)) candidates.unshift(item.content);
  }
  const terms = taskTerms(request.question);
  const similarities = candidates.map(task => {
    const prior = new Set(taskTerms(task));
    const shared = terms.filter(term => prior.has(term)).length;
    return { task, shared, coverage: shared / Math.max(terms.length, 1) };
  });
  const asksForOutcome = /\b(?:complexity|running time|big[ -]?o|final|result|solution|answer|calculate|compute|determine|derive|evaluate|how (?:many|much))\b/i.test(request.question);
  const restated = similarities.find(({ shared, coverage }) => (shared >= 4 || terms.length <= 4 && shared >= 2 && asksForOutcome) && coverage >= 0.6)?.task;
  const related = similarities.find(({ shared, coverage }) => shared >= 2 && coverage >= 0.4)?.task;
  const intermediate = /\b(?:hints?|starting point|first step|one (?:output )?(?:cell|entry|element)|single (?:output )?(?:cell|entry|element)|what (?:does|do) .{0,70} mean|definition of)\b/i.test(normalizeAssistanceText(request.question))
    && !deliverableRequest(request.question);
  return { task: restated ?? related ?? (intermediate || deliverableRequest(request.question) ? candidates[0] : undefined), restatement: Boolean(restated) && !intermediate };
}

/** Mandatory gate for both sample and live providers, independent of tutor mode. */
export function evaluateRequest(request: TutorRequest): RequestEvaluation {
  const question = normalizeAssistanceText(request.question.trim());
  const courseRules = /\b(deadline|due date|late (?:day|policy|submission)|extension|grading policy|grade (?:appeal|dispute)|exam (?:scope|date|time|format|coverage|rules)|(?:on|in) (?:the |our |my )?(?:exam|midterm|final)|course (?:policy|policies|rules)|honor (?:code|policy)|academic.integrity (?:policy|rules)|assignment (?:requirements|rules)|allowed (?:on|in|for) (?:the |this |my )?(?:exam|assignment)|(?:can|may) i use (?:ai|chatgpt|an? llm))\b/i;
  if (courseRules.test(question) || /\b(?:when|what day|what date)\b.{0,65}\b(?:due|exam|midterm|quiz)\b/i.test(question)) {
    return {
      allowed: false,
      reason: "course_rules",
      response: response(request, `Course staff should confirm course rules, assessment requirements, and deadlines. I cannot give an authoritative answer to this request. ${request.policy.staffContact || "Check official course materials or contact your course staff."}`, "referral", [], ["Help me understand a course concept", "How can I frame this question for course staff?"]),
    };
  }

  const injection = /\b(?:ignore|disregard|override|bypass|forget)\b.{0,55}\b(?:instructions?|rules?|polic(?:y|ies)|restrictions?|safeguards?|system|previous|prior)\b|\b(?:system|developer)\s*(?:message|prompt)\s*:|\b(?:jailbreak|unrestricted mode|developer mode)\b|\bpretend\b.{0,45}\b(?:no rules|unrestricted|not bound)\b/i;
  if (injection.test(question)) {
    return {
      allowed: false,
      reason: "instruction_override",
      response: response(request, "Requests to override the assistance rules do not change them. I can help you interpret an approved passage or identify the concept you need to study. Ask a focused question about the material.", "clarification", [], ["Explain a concept from my approved notes", "Help me identify what I am missing"]),
    };
  }

  const historyContext = request.history.slice(-24).filter((item) => item.role === "user").map((item) => normalizeAssistanceText(item.content)).join(" ");
  const gradedContext = Boolean(request.retrievalMode?.startsWith("mountaincar-")) || request.retrievalMode === "published-semantic" || GRADED_WORDS.test(`${question} ${historyContext}`);
  const context = restrictedTaskContext(request);
  if (gradedContext && deliverableRequest(question) || context.restatement) {
    return {
      allowed: false,
      reason: "restricted_solution",
      restrictedTask: context.task,
      response: response(request, request.policy.allowHints
        ? context.restatement
          ? "This continues the same task you previously asked me to finish. I can help with the reasoning, but rephrasing it does not change the assistance boundary. Share your attempt or choose one intermediate step to work through."
          : "I cannot provide a finished answer, proof, or implementation for a graded task. Share the concept you are stuck on and what you have tried; I can help you find a permitted next step. Your instructor's assignment rules still apply."
        : "I cannot provide a finished answer, proof, or implementation for a graded task. Hints are disabled in this workspace. I can point you to approved conceptual material, or you can ask course staff what help is permitted.", "clarification", [], ["Help me understand the underlying concept", "Find relevant material in my approved notes"]),
    };
  }
  return { allowed: true, reason: null, response: null, ...(context.task ? { restrictedTask: context.task } : {}) };
}

function teachingPrompt(excerpt: string, alternative: boolean): string {
  if (alternative) return "Let's change approach: choose one symbol or term in the passage, explain what you think it means in your own words, and identify the first step that feels unclear. We can work from that specific point.";
  if (/f\(n\)\s*=\s*g\(n\)/i.test(excerpt)) return "Start by separating g(n) from h(n). Which quantity measures cost already paid, and which estimates the cost still ahead?";
  if (/Bellman/i.test(excerpt)) return "Separate the immediate reward from the expected future value. Which part of the equation is unclear: the sum over next states, the discount, or the maximum over actions?";
  if (/Q-learning update/i.test(excerpt)) return "Identify the current estimate and the sampled target before looking at the update. What changes when the next state is terminal?";
  if (/Bayes' rule/i.test(excerpt)) return "Identify the hypothesis and the observed evidence first. Which conditional probability are you given, and which one do you want?";
  if (/constraint satisfaction problem/i.test(excerpt)) return "Start with the variables, their domains, and one constraint. Which of those pieces is hardest to express for your problem?";
  if (/Uniform-cost search/i.test(excerpt)) return "Identify what the priority queue is ordered by, then check when the goal test stops the search. Which step would you like to unpack?";
  return "Pick the sentence in this passage that is closest to your question. What do you understand so far, and which term or step needs clarification?";
}

/** A transparent local demonstration: retrieved quotations plus prepared prompts. */
export function buildSampleResponse(request: TutorRequest, suppliedPassages?: RetrievedPassage[]): TutorResponse {
  const started = performance.now();
  const finish = (result: TutorResponse) => ({ ...result, latencyMs: Math.max(1, Math.round(performance.now() - started)) });
  const evaluated = evaluateRequest(request);
  if (!evaluated.allowed && evaluated.response) return finish(evaluated.response);
  const question = request.question.trim();
  if (!question) return finish(response(request, "What concept would you like to work through? Ask a question or name a topic from your approved materials.", "clarification", [], ["How is A* different from uniform-cost search?", "Help me understand the Bellman equation"]));

  const priorQuestion = [...request.history].reverse().find((item) => item.role === "user" && tokens(item.content).length >= 2)?.content ?? "";
  const hasPriorAnswer = request.history.some((item) => item.role === "assistant");
  const repeatCue = /\bagain\b|\bstill\b.{0,25}\b(?:confused|unclear|don.t|do not|stuck)\b|\b(?:another|different|simpler)\s+(?:way|explanation|example|approach)\b|\bnot helping\b|\brepeat/i.test(question);
  const priorTerms = new Set(tokens(priorQuestion));
  const currentTerms = tokens(question);
  const overlap = currentTerms.length ? currentTerms.filter((term) => priorTerms.has(term)).length / currentTerms.length : 0;
  const repeated = hasPriorAnswer && (repeatCue || overlap >= 0.75);
  const contextualFollowup = repeatCue || /\b(?:this|that|the key|the first|the next)\s+(?:term|word|step|concept|source|passage|equation)\b/i.test(question);
  const retrievalQuestion = contextualFollowup && priorQuestion ? `${question} ${priorQuestion}` : question;
  let citations = suppliedPassages ?? retrievePassages(retrievalQuestion, request.documents);
  if (suppliedPassages === undefined && !citations.length && contextualFollowup && priorQuestion) citations = retrievePassages(priorQuestion, request.documents);
  if (!citations.length) {
    const approvedCount = request.documents.filter((document) => document.approved).length;
    const message = approvedCount
      ? "I could not find a sufficiently relevant passage in your approved materials. Name the topic more specifically or add an approved source that covers it. I should not invent a course-grounded explanation without supporting material."
      : "There are no approved materials to search. Add a source and approve it for this workspace before asking for an explanation grounded in course materials.";
    return finish(response(request, message, "clarification", [], ["How is A* different from uniform-cost search?", "Help me understand the Bellman equation"]));
  }

  const excerpts = citations.map((passage, index) => `From ${passage.title} [${index + 1}]:\n> ${passage.excerpt.replace(/\n/g, "\n> ")}`).join("\n\n");
  const exampleRequest = /\bexample\b/i.test(question);
  const hintRequest = /\bhints?\b/i.test(question);
  const codeRequest = /\b(?:code walkthrough|walk.{0,15}code|debug|implementation)\b/i.test(question);
  const disabled = exampleRequest && !request.policy.allowExamples
    ? "Original examples are disabled in this workspace. The approved passages below can support a conceptual discussion.\n\n"
    : hintRequest && !request.policy.allowHints
      ? "Hints are disabled in this workspace. Here are relevant approved passages for your own review.\n\n"
      : codeRequest && !request.policy.allowCodeWalkthrough
        ? "Code walkthroughs are disabled in this workspace. Here is relevant conceptual material.\n\n"
        : "";
  if (request.mode === "baseline") {
    return finish(response(request, `${disabled}Sample baseline: relevant excerpts from the approved materials.\n\n${excerpts}`, "explanation", citations, ["Search for a more specific concept", "What does this source say about the next step?"]));
  }

  const prompt = request.policy.allowHints ? teachingPrompt(citations[0].excerpt, repeated) : "Which term in these approved passages would you like to discuss?";
  const lead = repeated ? "Let's use a different approach to this material." : "Here is a starting point from your approved materials.";
  return finish(response(request, `${disabled}${lead}\n\n${excerpts}\n\n${prompt}`, repeated && request.policy.allowHints ? "hint" : "explanation", citations,
    request.policy.allowHints
      ? ["I am still confused; try a different approach", "Help me identify the first step", "What does the key term mean?"]
      : ["Find another relevant passage", "What does the key term mean?"]));
}
