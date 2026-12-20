// Pages that were removed on purpose (retired glossary, folded answers, dropped or
// drafted blog posts). They answer 410 Gone, not a redirect, so search engines drop them
// instead of passing a thin page's signals on to another URL.

const GONE_BLOG_SLUGS = new Set([
  "how-to-write-tracify-blog-posts",
  "agentic-ai-observability",
  "what-is-ai-observability",
  "ai-observability-best-practices",
  "ai-observability-platform",
  "ai-observability-tools",
  "ai-observability-dashboard",
  "generative-ai-observability",
  "ai-agent-observability-vs-apm",
  "monitoring-vs-observability",
  "ai-observability-metrics-that-matter",
  "prompt-versioning-production",
  "ai-agent-cost-optimization",
  "ai-agent-cost-per-task",
  "how-to-estimate-ai-agent-costs",
  "ai-agent-evaluation-in-production",
  "ai-agent-testing-unit-tests-production-evals",
  "agent-to-agent-protocol-guide",
  "ai-agent-audit-trail-compliance",
  "ai-agent-frameworks",
  "ai-agent-guardrails",
  "ai-infrastructure-stack",
  "ai-monitoring-toolchain",
  "ai-observability-vs-mlops",
  "ai-workflow-automation",
  "cloud-native-ai-tools",
  "data-quality-machine-learning",
  "enterprise-ai-adoption-trends",
  "llm-api-guide",
  "llm-as-a-judge-evaluation",
  "llm-gateway-model-routing",
  "llm-hallucination-detection",
  "prompt-engineering-guide",
  "rag-chatbot",
  "semantic-caching-llm-applications",
  "vector-database-guide",
  "ai-agent-cost-attribution",
  "reduce-llm-costs-without-hurting-quality",
  "ai-agent-failure-modes",
  "ai-agent-incident-response",
  "ai-agent-reliability-failures-retries-guardrails",
  "ai-agent-production-checklist",
  "ai-agent-slos-error-budgets",
  "ai-agent-memory-design",
  "ai-agent-security",
  "prompt-injection-defense",
  "browser-agent-observability",
  "voice-ai-agent-observability",
  "mcp-observability-guide",
  "human-in-the-loop-ai-agents",
  "multi-agent-orchestration-patterns",
  "context-window-management",
  "llm-latency-optimization",
  "rag-evaluation-guide",
  "prompt-versioning-and-prompt-management",
  "building-production-ready-ai-agents",
  "ai-agent-architecture",
  "ai-agent-release-checklist",
  "ai-evaluation-metrics",
  "llm-observability-metrics-that-matter",
  "ai-agent-monitoring",
  "what-is-agent-tracing-llm-observability",
  "ai-observability-complete-guide-ml-engineers",
  "cost-latency-monitoring-ai-agents",
  "multi-agent-observability-tracing-handoffs",
  "debugging-ai-agent-failures-with-traces",
  "instrumenting-ai-agents-for-observability",
  "agent-deployment-rollback-strategies",
  "ai-agent-drift-detection",
  "ai-agent-evaluation-datasets",
  "ai-agent-evaluation-practical-guide",
  "ai-agent-regression-testing",
  "ai-agent-trace-schema",
  "llm-tracing-explained",
  "structured-outputs-ai-agents",
  "tool-calling-reliability",
]);

const GONE_ANSWER_SLUGS = new Set([
  "add-tracing-to-openai-or-langgraph-agent",
  "catch-ai-agent-failures-before-customers",
  "debug-failing-ai-agent-run",
  "find-costliest-tool-or-model-call",
  "send-opentelemetry-traces-from-an-ai-agent",
  "trace-agent-workflow-with-low-overhead",
  "trace-ai-agent-request-lifecycle",
  "track-ai-agent-costs",
  "what-is-ai-agent-observability",
  "ai-agent-observability-without-per-seat-pricing",
  "alert-when-ai-agent-spends-too-much",
  "free-open-source-ai-agent-monitoring",
  "how-long-are-ai-agent-traces-kept",
  "keep-ai-agent-traces-in-the-eu",
  "see-what-your-coding-agent-did",
  "trace-a-multi-agent-system",
  "trace-llm-calls-without-a-proxy",
  "ai-agent-observability-best-practices",
  "what-is-a-trace-viewer",
  "arize-alternative-for-agents",
  "opentelemetry-ingestion-for-ai-agents",
]);

export function isGonePath(rawPathname: string): boolean {
  const pathname = rawPathname.length > 1 ? rawPathname.replace(/\/+$/, "") : rawPathname;
  if (pathname === "/glossary" || pathname.startsWith("/glossary/")) return true;
  if (pathname === "/use-cases" || pathname.startsWith("/use-cases/")) return true;
  if (pathname === "/answers") return true;
  if (pathname.startsWith("/answers/")) return GONE_ANSWER_SLUGS.has(pathname.slice("/answers/".length));
  if (pathname.startsWith("/blog/")) return GONE_BLOG_SLUGS.has(pathname.slice("/blog/".length));
  return false;
}

export function goneResponse(): Response {
  return new Response("410 Gone: this page was removed.", {
    status: 410,
    headers: { "content-type": "text/plain; charset=utf-8", "x-robots-tag": "noindex", "cache-control": "public, max-age=3600" },
  });
}
