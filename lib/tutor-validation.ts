import type { AssistancePolicy, CourseDocument, TutorRequest } from "./course-types.ts";

// Parsed fields have much tighter character limits below. The transport budget
// also accommodates UTF-8 and JSON escaping for otherwise valid source text.
export const MAX_REQUEST_BYTES = 1_800_000;

export class RequestValidationError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "RequestValidationError";
    this.status = status;
  }
}

function record(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new RequestValidationError(`${label} must be an object.`);
  }
  return value as Record<string, unknown>;
}

function text(value: unknown, label: string, max: number, allowEmpty = false): string {
  if (typeof value !== "string" || value.length > max || (!allowEmpty && !value.trim())) {
    throw new RequestValidationError(`${label} must be ${allowEmpty ? "at most" : "between 1 and"} ${max} characters.`);
  }
  return value.trim();
}

function flag(value: unknown, label: string): boolean {
  if (typeof value !== "boolean") throw new RequestValidationError(`${label} must be true or false.`);
  return value;
}

export function validateTutorInput(value: unknown): TutorRequest {
  const input = record(value, "Request");
  const question = text(input.question, "Question", 2_000);
  if (input.retrievalMode !== undefined && !["workspace", "mountaincar-semantic", "mountaincar-keyword", "published-semantic"].includes(input.retrievalMode as string)) {
    throw new RequestValidationError("Choose workspace, Mountain Car semantic, or Mountain Car keyword retrieval.");
  }
  if (input.learnerLevel !== undefined && !["beginner", "intermediate", "advanced"].includes(input.learnerLevel as string)) {
    throw new RequestValidationError("Choose beginner, intermediate, or advanced explanations.");
  }
  if (input.mode !== "guided" && input.mode !== "baseline") {
    throw new RequestValidationError("Choose guided or baseline mode.");
  }
  if (!Array.isArray(input.history) || input.history.length > 24) {
    throw new RequestValidationError("Conversation history is limited to 24 messages.");
  }
  const history = input.history.map((item, i): TutorRequest["history"][number] => {
    const entry = record(item, `History item ${i + 1}`);
    if (entry.role !== "user" && entry.role !== "assistant") {
      throw new RequestValidationError("History roles must be user or assistant.");
    }
    return { role: entry.role, content: text(entry.content, "History message", 6_000) };
  });
  if (!Array.isArray(input.documents) || input.documents.length > 24) {
    throw new RequestValidationError("A workspace may send at most 24 documents.");
  }
  let totalDocumentCharacters = 0;
  const identifiers = new Set<string>();
  const documents: CourseDocument[] = input.documents.map((item, i) => {
    const doc = record(item, `Document ${i + 1}`);
    const id = text(doc.id, "Document ID", 128);
    if (identifiers.has(id)) throw new RequestValidationError("Document IDs must be unique.");
    identifiers.add(id);
    if (doc.kind !== "notes" && doc.kind !== "practice" && doc.kind !== "reference") {
      throw new RequestValidationError("Document kind must be notes, practice, or reference.");
    }
    if (doc.origin !== "sample" && doc.origin !== "upload") {
      throw new RequestValidationError("Document origin must be sample or upload.");
    }
    const content = text(doc.content, "Document content", 40_000);
    totalDocumentCharacters += content.length;
    if (totalDocumentCharacters > 120_000) {
      throw new RequestValidationError("The combined document text is limited to 120,000 characters.", 413);
    }
    return {
      id,
      title: text(doc.title, "Document title", 200),
      topic: text(doc.topic, "Document topic", 120),
      kind: doc.kind,
      content,
      approved: flag(doc.approved, "Document approval"),
      origin: doc.origin,
      updatedAt: text(doc.updatedAt, "Document update date", 64),
    };
  });
  const rawPolicy = record(input.policy, "Assistance policy");
  const policy: AssistancePolicy = {
    courseName: text(rawPolicy.courseName, "Course name", 160),
    staffContact: text(rawPolicy.staffContact, "Staff contact", 500, true),
    allowExamples: flag(rawPolicy.allowExamples, "Example setting"),
    allowHints: flag(rawPolicy.allowHints, "Hint setting"),
    allowCodeWalkthrough: flag(rawPolicy.allowCodeWalkthrough, "Code walkthrough setting"),
    requireCitations: flag(rawPolicy.requireCitations, "Citation setting"),
    referCourseRules: flag(rawPolicy.referCourseRules, "Course-rule referral setting"),
  };
  let connection: TutorRequest["connection"];
  if (input.connection !== undefined) {
    const rawConnection = record(input.connection, "Model connection");
    if (rawConnection.allowExternal !== true) {
      throw new RequestValidationError("Authorize external processing before connecting a model.");
    }
    const apiKey = text(rawConnection.apiKey, "API key", 1_024);
    const model = text(rawConnection.model, "Model ID", 200);
    if (/\s/.test(apiKey) || /[\u0000-\u001f\u007f]/.test(model)) {
      throw new RequestValidationError("The model connection contains invalid characters.");
    }
    connection = { apiKey, model, allowExternal: true };
  }
  return {
    question, mode: input.mode, history, documents, policy,
    retrievalMode: (input.retrievalMode ?? "workspace") as TutorRequest["retrievalMode"],
    learnerLevel: (input.learnerLevel ?? "beginner") as TutorRequest["learnerLevel"],
    ...(connection ? { connection } : {}),
  };
}

/** Limit actual streamed bytes, including requests without Content-Length. */
export async function readTutorRequest(request: Request): Promise<TutorRequest> {
  const contentType = request.headers.get("content-type")?.split(";", 1)[0].trim();
  if (contentType !== "application/json") {
    throw new RequestValidationError("Send the request as application/json.", 415);
  }
  const statedLength = Number(request.headers.get("content-length") || 0);
  if (statedLength > MAX_REQUEST_BYTES) {
    throw new RequestValidationError("The request is too large. Use fewer or shorter documents.", 413);
  }
  if (!request.body) throw new RequestValidationError("The request body is empty.");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_REQUEST_BYTES) {
        await reader.cancel();
        throw new RequestValidationError("The request is too large. Use fewer or shorter documents.", 413);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  let decoded: unknown;
  try {
    decoded = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw new RequestValidationError("The request body must contain valid JSON.");
  }
  return validateTutorInput(decoded);
}
