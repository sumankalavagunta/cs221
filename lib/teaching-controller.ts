import type { TeachingDecision, TutorRequest } from "./course-types.ts";

/** Explicit prototype controller: rules select a strategy, the LLM realizes it. */
export function chooseTeachingStrategy(input: TutorRequest, hasEvidence: boolean, blockedKind?: "referral" | "clarification"): TeachingDecision {
  const learnerLevel = input.learnerLevel ?? "beginner";
  if (blockedKind) return { learnerLevel, strategy: blockedKind === "referral" ? "refer" : "clarify", reason: "The request requires staff confirmation or exceeds the configured assistance boundary." };
  if (!hasEvidence) return { learnerLevel, strategy: "clarify", reason: "The selected corpus did not supply usable evidence." };
  if (input.mode === "baseline") return { learnerLevel, strategy: "explain", reason: "Baseline mode gives a direct explanation using the same retrieved evidence." };
  const priorAnswers = input.history.some((message) => message.role === "assistant");
  if (priorAnswers && /\b(?:still|confused|simpler|different|not helping|don.t understand|do not understand)\b/i.test(input.question)) {
    return { learnerLevel, strategy: "check_understanding", reason: "The student reports continued confusion; isolate one concept and check it before continuing." };
  }
  if (input.policy.allowHints && /\b(?:hint|stuck|start|starting|first step)\b/i.test(input.question)) {
    return { learnerLevel, strategy: "hint", reason: "The student asked for a permitted conceptual starting point." };
  }
  return { learnerLevel, strategy: "explain", reason: "Explain the requested concept at the student's selected level, then check understanding." };
}
