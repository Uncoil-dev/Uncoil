import type { NextConfig } from "next";

/**
 * Identifies this build. Both the server route /api/build-id and the browser bundle carry the same
 * value, so an open tab can tell when the server it talks to has moved on to a newer build.
 * Empty when no commit is known (local builds), which turns the update prompt off.
 */
const buildId = (process.env.SOURCE_COMMIT || process.env.VERCEL_GIT_COMMIT_SHA || "").trim().slice(0, 12);

const nextConfig: NextConfig = {
  env: { NEXT_PUBLIC_BUILD_ID: buildId },
  // Branded 404 for URLs that match no route at all (see src/app/global-not-found.tsx).
  experimental: { globalNotFound: true },
  // Allow a second dev server to run alongside the first. Next refuses to start
  // two dev instances that share a build directory, which otherwise makes it
  // impossible to run the marketing host and a regional cloud host side by side
  // the way they exist in production.
  distDir: process.env.NEXT_DIST_DIR ?? ".next",
  // The Dockerfile sets this so the image only ships the files the server
  // needs instead of the full source tree and every dependency. Left unset,
  // builds (Nixpacks, Vercel, local) behave exactly as before.
  output: process.env.NEXT_OUTPUT === "standalone" ? "standalone" : undefined,
  allowedDevOrigins: ["localhost", "127.0.0.1"],
  typescript: {
    tsconfigPath: process.env.NODE_ENV === "production" ? "tsconfig.build.json" : "tsconfig.json",
  },
  // The docs loader discovers Markdoc files through fs at build/render time.
  // Include them in Vercel's traced server functions so deployed docs pages
  // have the same content repository available as local builds.
  outputFileTracingIncludes: {
    "/*": ["./content/docs/**/*.mdoc"],
  },
  // Files in /public are served with `max-age=0` by default, so a returning visitor re-asks the
  // server about every image on every page. These folders hold images that are replaced by
  // uploading a new file, so a day of caching plus a day of background refresh keeps replaced images from staying stale.
  async headers() {
    const cache = [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=86400" }];
    // Sent on every response. HSTS carries no includeSubDomains or preload on purpose: other
    // subdomains may still serve plain HTTP, and a preload entry cannot be taken back quickly.
    const baseline = [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
      { key: "Strict-Transport-Security", value: "max-age=31536000" },
    ];
    return [
      // Only the public demo dashboard is framed (by the marketing site, from the regional cloud host).
      {
        source: "/demo/:path*",
        headers: [
          ...baseline,
          { key: "Content-Security-Policy", value: "frame-ancestors 'self' https://uncoil.dev https://www.uncoil.dev" },
        ],
      },
      // Every other page refuses to be framed by other sites.
      {
        source: "/((?!demo(?:/|$)).*)",
        headers: [
          ...baseline,
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'self'" },
        ],
      },
      ...["/media", "/images", "/logos"].map((dir) => ({ source: `${dir}/:path*`, headers: cache })),
    ];
  },
  async rewrites() {
    // The docs index and every page are also plain Markdown at /docs.md and /docs/<slug>.md (listed in llms.txt).
    return [
      { source: "/docs.md", destination: "/api/docs/markdown" },
      { source: "/docs/:slug.md", destination: "/api/docs/markdown/:slug" },
    ];
  },
  async redirects() {
    return [
      // Search engines asked for /blog/<slug>.md and got 404s. Send them to the real page.
      { source: "/blog/:slug.md", destination: "/blog/:slug", permanent: true },
      { source: "/checkout", destination: "/pricing", permanent: true },
      { source: "/securitySecurity", destination: "/security", permanent: true },
      // Old blog URLs from before the rename.
      // Old comparison posts that now live on /compare: one hop, no chain through /blog.
      { source: "/blog/langfuse-vs-tracify", destination: "/compare/langfuse", permanent: true },
      { source: "/blog/langsmith-vs-tracify", destination: "/compare/langsmith", permanent: true },
      { source: "/blog/arize-vs-tracify", destination: "/compare/arize-phoenix", permanent: true },
      { source: "/blog/braintrust-vs-tracify", destination: "/compare/braintrust", permanent: true },
      { source: "/blog/datadog-vs-tracify", destination: "/compare/datadog", permanent: true },
      { source: "/blog/:name(.+)-vs-tracify", destination: "/blog/:name-vs-uncoil", permanent: true },
      { source: "/blog/how-to-write-tracify-blog-posts", destination: "/blog", permanent: true },
      // Merged into the complete AI agent observability guide.
      { source: "/blog/agentic-ai-observability", destination: "/blog/ai-agent-observability-complete-guide", permanent: true },
      { source: "/blog/what-is-ai-observability", destination: "/blog/ai-agent-observability-complete-guide", permanent: true },
      { source: "/blog/ai-observability-best-practices", destination: "/blog/ai-agent-observability-complete-guide", permanent: true },
      { source: "/blog/ai-observability-platform", destination: "/blog/ai-agent-observability-complete-guide", permanent: true },
      { source: "/blog/ai-observability-tools", destination: "/blog/ai-agent-observability-complete-guide", permanent: true },
      { source: "/blog/ai-observability-dashboard", destination: "/blog/ai-agent-observability-complete-guide", permanent: true },
      { source: "/blog/generative-ai-observability", destination: "/blog/ai-agent-observability-complete-guide", permanent: true },
      { source: "/blog/ai-agent-observability-vs-apm", destination: "/blog/ai-agent-observability-complete-guide", permanent: true },
      { source: "/blog/monitoring-vs-observability", destination: "/blog/ai-agent-observability-complete-guide", permanent: true },
      // Merged near-duplicate posts: 301 to the one canonical page.
      { source: "/blog/ai-observability-metrics-that-matter", destination: "/blog/ai-agent-observability-complete-guide", permanent: true },
      { source: "/blog/prompt-versioning-production", destination: "/blog/ai-agent-regression-testing", permanent: true },
      { source: "/blog/ai-agent-cost-optimization", destination: "/blog/how-to-track-llm-token-usage", permanent: true },
      { source: "/blog/ai-agent-cost-per-task", destination: "/blog/how-to-track-llm-token-usage", permanent: true },
      { source: "/blog/how-to-estimate-ai-agent-costs", destination: "/blog/how-to-track-llm-token-usage", permanent: true },
      { source: "/blog/ai-agent-evaluation-in-production", destination: "/blog/ai-agent-evaluation-practical-guide", permanent: true },
      { source: "/blog/ai-agent-testing-unit-tests-production-evals", destination: "/blog/ai-agent-evaluation-practical-guide", permanent: true },
      // Unpublished posts: the compare posts that a /compare page carries, then posts that competed with a stronger guide or sat off-topic.
      { source: "/blog/langfuse-vs-uncoil", destination: "/compare/langfuse", permanent: true },
      { source: "/blog/langsmith-vs-uncoil", destination: "/compare/langsmith", permanent: true },
      { source: "/blog/braintrust-vs-uncoil", destination: "/compare/braintrust", permanent: true },
      { source: "/blog/datadog-vs-uncoil", destination: "/compare/datadog", permanent: true },
      { source: "/blog/arize-vs-uncoil", destination: "/compare/arize-phoenix", permanent: true },
      { source: "/blog/agent-to-agent-protocol-guide", destination: "/blog/trace-langgraph-agents", permanent: true },
      { source: "/blog/agentops-vs-uncoil", destination: "/compare/agentops", permanent: true },
      { source: "/blog/ai-agent-audit-trail-compliance", destination: "/blog/ai-agent-regression-testing", permanent: true },
      { source: "/blog/ai-agent-frameworks", destination: "/blog/ai-agent-regression-testing", permanent: true },
      { source: "/blog/ai-agent-guardrails", destination: "/blog/ai-agent-regression-testing", permanent: true },
      { source: "/blog/ai-infrastructure-stack", destination: "/blog/ai-agent-observability-complete-guide", permanent: true },
      { source: "/blog/ai-monitoring-toolchain", destination: "/blog/ai-agent-observability-complete-guide", permanent: true },
      { source: "/blog/ai-observability-vs-mlops", destination: "/blog/ai-agent-observability-complete-guide", permanent: true },
      { source: "/blog/ai-workflow-automation", destination: "/blog/ai-agent-regression-testing", permanent: true },
      { source: "/blog/cloud-native-ai-tools", destination: "/blog/ai-agent-observability-complete-guide", permanent: true },
      { source: "/blog/data-quality-machine-learning", destination: "/blog/ai-agent-evaluation-datasets", permanent: true },
      { source: "/blog/enterprise-ai-adoption-trends", destination: "/blog/ai-agent-observability-complete-guide", permanent: true },
      { source: "/blog/laminar-vs-uncoil", destination: "/compare", permanent: true },
      { source: "/blog/langwatch-vs-uncoil", destination: "/compare", permanent: true },
      { source: "/blog/latitude-vs-uncoil", destination: "/compare", permanent: true },
      { source: "/blog/llm-api-guide", destination: "/blog/ai-agent-observability-complete-guide", permanent: true },
      { source: "/blog/llm-as-a-judge-evaluation", destination: "/blog/ai-agent-evaluation-practical-guide", permanent: true },
      { source: "/blog/llm-gateway-model-routing", destination: "/blog/ai-agent-observability-complete-guide", permanent: true },
      { source: "/blog/llm-hallucination-detection", destination: "/blog/ai-agent-evaluation-practical-guide", permanent: true },
      { source: "/blog/newrelic-vs-uncoil", destination: "/compare", permanent: true },
      { source: "/blog/openobserve-vs-uncoil", destination: "/compare", permanent: true },
      { source: "/blog/parea-ai-vs-uncoil", destination: "/compare", permanent: true },
      { source: "/blog/portkey-vs-uncoil", destination: "/compare", permanent: true },
      { source: "/blog/prompt-engineering-guide", destination: "/blog/ai-agent-regression-testing", permanent: true },
      { source: "/blog/rag-chatbot", destination: "/blog/ai-agent-evaluation-practical-guide", permanent: true },
      { source: "/blog/semantic-caching-llm-applications", destination: "/blog/how-to-track-llm-token-usage", permanent: true },
      { source: "/blog/vector-database-guide", destination: "/blog/ai-agent-evaluation-practical-guide", permanent: true },
      { source: "/blog/vellum-vs-uncoil", destination: "/compare", permanent: true },
      { source: "/blog/whylabs-vs-uncoil", destination: "/compare", permanent: true },
      // Posts folded into the guide that covers the same search.
      // Posts unpublished for having no search traffic; each goes to the closest published post.
      { source: "/blog/ai-agent-cost-attribution", destination: "/blog/how-to-track-llm-token-usage", permanent: true },
      { source: "/blog/reduce-llm-costs-without-hurting-quality", destination: "/blog/how-to-track-llm-token-usage", permanent: true },
      { source: "/blog/ai-agent-failure-modes", destination: "/blog/debug-ai-agents-in-production", permanent: true },
      { source: "/blog/ai-agent-incident-response", destination: "/blog/debug-ai-agents-in-production", permanent: true },
      { source: "/blog/ai-agent-reliability-failures-retries-guardrails", destination: "/blog/tool-calling-reliability", permanent: true },
      { source: "/blog/ai-agent-production-checklist", destination: "/blog/ai-agent-regression-testing", permanent: true },
      { source: "/blog/ai-agent-slos-error-budgets", destination: "/blog/ai-agent-observability-complete-guide", permanent: true },
      { source: "/blog/ai-agent-memory-design", destination: "/blog/ai-agent-observability-complete-guide", permanent: true },
      { source: "/blog/ai-agent-security", destination: "/blog/ai-agent-trace-schema", permanent: true },
      { source: "/blog/prompt-injection-defense", destination: "/blog/ai-agent-trace-schema", permanent: true },
      { source: "/blog/browser-agent-observability", destination: "/blog/ai-agent-observability-complete-guide", permanent: true },
      { source: "/blog/voice-ai-agent-observability", destination: "/blog/ai-agent-observability-complete-guide", permanent: true },
      { source: "/blog/mcp-observability-guide", destination: "/blog/tool-calling-reliability", permanent: true },
      { source: "/blog/human-in-the-loop-ai-agents", destination: "/blog/ai-agent-evaluation-practical-guide", permanent: true },
      { source: "/blog/multi-agent-orchestration-patterns", destination: "/blog/trace-langgraph-agents", permanent: true },
      { source: "/blog/context-window-management", destination: "/blog/how-to-track-llm-token-usage", permanent: true },
      { source: "/blog/llm-latency-optimization", destination: "/blog/ai-agent-observability-complete-guide", permanent: true },
      { source: "/blog/rag-evaluation-guide", destination: "/blog/ai-agent-evaluation-practical-guide", permanent: true },
      { source: "/blog/prompt-versioning-and-prompt-management", destination: "/blog/ai-agent-regression-testing", permanent: true },
      { source: "/blog/building-production-ready-ai-agents", destination: "/blog/ai-agent-regression-testing", permanent: true },
      { source: "/blog/ai-agent-architecture", destination: "/blog/ai-agent-regression-testing", permanent: true },
      { source: "/blog/ai-agent-release-checklist", destination: "/blog/agent-deployment-rollback-strategies", permanent: true },
      { source: "/blog/ai-evaluation-metrics", destination: "/blog/ai-agent-evaluation-practical-guide", permanent: true },
      { source: "/blog/llm-observability-metrics-that-matter", destination: "/blog/ai-agent-observability-complete-guide", permanent: true },
      // Answers that repeated a stronger guide or product page.
      { source: "/answers/add-tracing-to-openai-or-langgraph-agent", destination: "/integrations", permanent: true },
      { source: "/answers/catch-ai-agent-failures-before-customers", destination: "/blog/ai-agent-observability-complete-guide", permanent: true },
      { source: "/answers/debug-failing-ai-agent-run", destination: "/blog/debug-ai-agents-in-production", permanent: true },
      { source: "/answers/find-costliest-tool-or-model-call", destination: "/product/cost-dashboard", permanent: true },
      { source: "/answers/send-opentelemetry-traces-from-an-ai-agent", destination: "/docs/integrations", permanent: true },
      { source: "/answers/trace-agent-workflow-with-low-overhead", destination: "/docs/migrate-from-proxy-logging", permanent: true },
      { source: "/answers/trace-ai-agent-request-lifecycle", destination: "/answers/prompt-tracing-for-ai-workflows", permanent: true },
      { source: "/answers/track-ai-agent-costs", destination: "/product/cost-dashboard", permanent: true },
      { source: "/answers/what-is-ai-agent-observability", destination: "/blog/ai-agent-observability-complete-guide", permanent: true },
      // The monitoring post was folded into the complete guide, which Google already ranks for that search.
      { source: "/blog/ai-agent-monitoring", destination: "/blog/ai-agent-observability-complete-guide", permanent: true },
      // Short answers folded into the page that covers the same question in full.
      { source: "/answers", destination: "/answers/prompt-tracing-for-ai-workflows", permanent: true },
      { source: "/answers/ai-agent-observability-without-per-seat-pricing", destination: "/pricing", permanent: true },
      { source: "/answers/alert-when-ai-agent-spends-too-much", destination: "/docs/spend-guard", permanent: true },
      { source: "/answers/free-open-source-ai-agent-monitoring", destination: "/best-llm-observability-tools", permanent: true },
      { source: "/answers/how-long-are-ai-agent-traces-kept", destination: "/docs/plans-and-limits", permanent: true },
      { source: "/answers/keep-ai-agent-traces-in-the-eu", destination: "/docs/data-regions", permanent: true },
      { source: "/answers/see-what-your-coding-agent-did", destination: "/docs/claude-code-observability", permanent: true },
      { source: "/answers/trace-a-multi-agent-system", destination: "/blog/trace-langgraph-agents", permanent: true },
      { source: "/answers/trace-llm-calls-without-a-proxy", destination: "/docs/migrate-from-proxy-logging", permanent: true },
      // The glossary is retired. Terms with a closer live page go there; the rest go to the complete guide.
      { source: "/glossary/:term(cost-per-run|cost-budget|llm-cost-tracking|token|tokens|token-usage|input-tokens)", destination: "/blog/how-to-track-llm-token-usage", permanent: true },
      { source: "/glossary/:term(llm-tracing|span|trace-id|ai-agent-trace|span-event|span-attributes|parent-span|trace-context-propagation|distributed-tracing|trace-sampling)", destination: "/blog/llm-tracing-explained", permanent: true },
      { source: "/glossary/:term(opentelemetry|otel|instrumentation|auto-instrumentation)", destination: "/blog/opentelemetry-llm-tracing", permanent: true },
      { source: "/glossary/:term(trace-waterfall|trace-viewer)", destination: "/product/trace-viewer", permanent: true },
      { source: "/glossary/:term(tool-call|tool-calling|tool-use)", destination: "/product/tool-calls", permanent: true },
      { source: "/glossary/:term(regression-testing|agent-evaluation|prompt-regression)", destination: "/blog/ai-agent-regression-testing", permanent: true },
      { source: "/glossary/:term(golden-dataset|evaluation-dataset|ground-truth)", destination: "/blog/ai-agent-evaluation-datasets", permanent: true },
      { source: "/glossary/:term(llm-as-a-judge|offline-evaluation|benchmark)", destination: "/blog/ai-agent-evaluation-practical-guide", permanent: true },
      { source: "/glossary/agent-drift", destination: "/blog/ai-agent-drift-detection", permanent: true },
      { source: "/glossary/structured-output", destination: "/blog/structured-outputs-ai-agents", permanent: true },
      { source: "/glossary/:term(model-fallback|retry-with-backoff)", destination: "/blog/tool-calling-reliability", permanent: true },
      { source: "/glossary/prompt-caching", destination: "/docs/prompt-caching", permanent: true },
      { source: "/glossary/pii-redaction", destination: "/docs/redaction", permanent: true },
      { source: "/glossary/:term(prompt-versioning|prompt-template)", destination: "/docs/prompts", permanent: true },
      { source: "/glossary/:term(time-to-first-token|p95-latency|throughput)", destination: "/docs/costs", permanent: true },
      { source: "/glossary/human-feedback", destination: "/docs/feedback-and-scores", permanent: true },
      { source: "/glossary/human-in-the-loop", destination: "/docs/annotation-queues", permanent: true },
      { source: "/glossary/rate-limit", destination: "/tools/rate-limit-calculator", permanent: true },
      { source: "/glossary/:term*", destination: "/blog/ai-agent-observability-complete-guide", permanent: true },
      // Old post URLs that still get Google impressions. Each goes to the closest live post.
      { source: "/blog/what-is-agent-tracing-llm-observability", destination: "/blog/llm-tracing-explained", permanent: true },
      { source: "/blog/ai-observability-complete-guide-ml-engineers", destination: "/blog/ai-agent-observability-complete-guide", permanent: true },
      { source: "/blog/cost-latency-monitoring-ai-agents", destination: "/blog/ai-agent-observability-complete-guide", permanent: true },
      { source: "/blog/multi-agent-observability-tracing-handoffs", destination: "/blog/trace-langgraph-agents", permanent: true },
      { source: "/blog/debugging-ai-agent-failures-with-traces", destination: "/blog/debug-ai-agents-in-production", permanent: true },
      // Pages that competed for the same search as a stronger page: 301 to the one that should rank.
      { source: "/blog/instrumenting-ai-agents-for-observability", destination: "/blog/ai-agent-observability-complete-guide", permanent: true },
      { source: "/answers/ai-agent-observability-best-practices", destination: "/blog/ai-agent-observability-complete-guide", permanent: true },
      { source: "/answers/what-is-a-trace-viewer", destination: "/product/trace-viewer", permanent: true },
      { source: "/answers/arize-alternative-for-agents", destination: "/compare/arize-phoenix", permanent: true },
      { source: "/answers/opentelemetry-ingestion-for-ai-agents", destination: "/docs/integrations", permanent: true },
      // The Norwegian and German pages are off for now. Send them to the English pages.
      { source: "/:locale(no|de)", destination: "/", permanent: false },
      { source: "/:locale(no|de)/:path*", destination: "/:path*", permanent: false },
      // The old /playground sandbox is gone; the demo project is the one demo.
      { source: "/playground/:view(dashboards|explore|prompts|scores|evaluators|human-annotation|datasets|experiments|settings|alerts|costs|playground|sessions|tracing|users)", destination: "/demo/project/:view", permanent: false },
      { source: "/playground/:path*", destination: "/demo/project", permanent: false },
      { source: "/playground", destination: "/demo/project", permanent: false },
      // Create-form aliases resolve at the request layer so client navigation never
      // renders a page whose only job is to call redirect(). Query values on the
      // incoming request are passed through and merged with `view=create`.
      {
        source: "/dashboard/:projectId/alerts/new",
        destination: "/dashboard/:projectId/alerts?view=create",
        permanent: false,
      },
      {
        source: "/dashboard/:projectId/dashboards/new",
        destination: "/dashboard/:projectId/dashboards?view=create",
        permanent: false,
      },
    ];
  },
};

export default nextConfig;
