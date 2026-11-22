import seedData from "../data/mountaincar.seed.json" with { type: "json" };
import type { CourseDocument, RetrievedPassage } from "./course-types.ts";

interface SeedSource {
  id: string;
  title: string;
  url: string;
  kind: string;
  section: string | number;
  content: string;
  topics?: string[];
  sourceType?: string;
}

export const mountainCarSeed = seedData as {
  schemaVersion: number;
  corpusId: string;
  title: string;
  generatedAt: string;
  provenanceNote: string;
  sources: SeedSource[];
};

export const mountainCarDocuments: CourseDocument[] = mountainCarSeed.sources.map((source) => ({
  id: source.id,
  title: source.title,
  topic: source.topics?.join(", ") || "Mountain Car",
  kind: "reference",
  content: source.content,
  approved: true, // Included in this local demo; not a claim of instructor approval.
  origin: "sample",
  updatedAt: mountainCarSeed.generatedAt,
}));

/** Resolve evidence against our seed, never against text supplied by a client. */
export function corpusPassage(id: string, score: number): RetrievedPassage | undefined {
  const index = mountainCarSeed.sources.findIndex((source) => source.id === id);
  if (index < 0) return undefined;
  const source = mountainCarSeed.sources[index];
  return {
    documentId: source.id,
    title: source.title,
    topic: source.topics?.join(", ") || "Mountain Car",
    excerpt: source.content,
    section: index + 1,
    score,
    sourceUrl: source.url,
    sourceType: source.sourceType || source.kind,
    sourceSection: String(source.section),
  };
}

export function publicCorpus() {
  return {
    id: mountainCarSeed.corpusId,
    title: mountainCarSeed.title,
    provenanceNote: mountainCarSeed.provenanceNote,
    sources: mountainCarSeed.sources,
  };
}
