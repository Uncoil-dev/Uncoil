import type { UseCaseSlug } from "./use-cases";

/** The docs page each use case page sends readers to, so "Read the docs" lands on the guide for that workload instead of the docs index. */
export const useCaseDocs: Record<UseCaseSlug, string> = {
  research: "trace-anatomy",
  support: "tool-calls",
  automation: "resilience-testing",
  "tool-calling": "tool-calls",
  coding: "coding-agent-plugins",
  rag: "trace-anatomy",
  voice: "trace-anatomy",
  browser: "playwright",
  "multi-agent": "trace-anatomy",
  chatbot: "trace-anatomy",
  sales: "tool-calls",
  sql: "tool-calls",
  documents: "trace-anatomy",
  "cost-control": "costs",
  release: "release-gates",
  copilot: "tool-calls",
  mcp: "mcp-server",
};

export function docsHrefForUseCase(slug: string) {
  const doc = (useCaseDocs as Record<string, string | undefined>)[slug];
  return doc ? `/docs/${doc}` : "/docs";
}
