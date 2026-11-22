export type TutorMode = "guided" | "baseline";
export type RetrievalMode = "workspace" | "mountaincar-semantic" | "mountaincar-keyword" | "published-semantic";
export type LearnerLevel = "beginner" | "intermediate" | "advanced";
export type ViewName = "tutor" | "library" | "insights" | "settings";

export interface CourseDocument {
  id: string;
  title: string;
  topic: string;
  kind: "notes" | "practice" | "reference";
  content: string;
  approved: boolean;
  origin: "sample" | "upload";
  updatedAt: string;
}

export interface AssistancePolicy {
  courseName: string;
  allowExamples: boolean;
  allowHints: boolean;
  allowCodeWalkthrough: boolean;
  requireCitations: boolean;
  referCourseRules: boolean;
  staffContact: string;
}

export interface RetrievedPassage {
  documentId: string;
  title: string;
  topic: string;
  excerpt: string;
  score: number;
  section: number;
  sourceUrl?: string;
  sourceType?: string;
  sourceSection?: string;
}

export interface RetrievalDetails {
  method: "lexical" | "semantic";
  status: "ready" | "unavailable" | "no_match";
  corpusId: string;
  embeddingModel?: string;
  dimensions?: number;
  chunkCount?: number;
  latencyMs?: number;
  candidates: RetrievedPassage[];
}

export interface TeachingDecision {
  strategy: "explain" | "hint" | "check_understanding" | "clarify" | "refer";
  reason: string;
  learnerLevel: LearnerLevel;
}

export interface TutorRequest {
  question: string;
  mode: TutorMode;
  history: { role: "user" | "assistant"; content: string }[];
  documents: CourseDocument[];
  policy: AssistancePolicy;
  retrievalMode?: RetrievalMode;
  learnerLevel?: LearnerLevel;
  /** Transient browser-memory connection. Never store in a StudySession. */
  connection?: {
    apiKey: string;
    model: string;
    allowExternal: true;
  };
}

export interface TutorResponse {
  id: string;
  message: string;
  kind: "explanation" | "hint" | "clarification" | "referral";
  citations: RetrievedPassage[];
  suggestions: string[];
  provider: "sample" | "live";
  policyNotice: string;
  latencyMs: number;
  trace: { label: string; status: "complete" | "skipped" }[];
  retrieval?: RetrievalDetails;
  teaching?: TeachingDecision;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  response?: TutorResponse;
  feedback?: "helpful" | "unhelpful";
}

export interface StudySession {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  mode: TutorMode;
  retrievalMode?: RetrievalMode;
  learnerLevel?: LearnerLevel;
  messages: ChatMessage[];
}
