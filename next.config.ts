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
      { source: "/blog/langfuse-vs-tracify", destination: "/compare/langfuse", permanent: true },
      { source: "/blog/langsmith-vs-tracify", destination: "/compare/langsmith", permanent: true },
      { source: "/blog/arize-vs-tracify", destination: "/compare/arize-phoenix", permanent: true },
      { source: "/blog/braintrust-vs-tracify", destination: "/compare/braintrust", permanent: true },
      { source: "/blog/datadog-vs-tracify", destination: "/compare/datadog", permanent: true },
      { source: "/blog/:name(.+)-vs-tracify", destination: "/blog/:name-vs-uncoil", permanent: true },
      { source: "/blog/langfuse-vs-uncoil", destination: "/compare/langfuse", permanent: true },
      { source: "/blog/langsmith-vs-uncoil", destination: "/compare/langsmith", permanent: true },
      { source: "/blog/braintrust-vs-uncoil", destination: "/compare/braintrust", permanent: true },
      { source: "/blog/datadog-vs-uncoil", destination: "/compare/datadog", permanent: true },
      { source: "/blog/arize-vs-uncoil", destination: "/compare/arize-phoenix", permanent: true },
      // Thin setup pages folded into the docs pages that cover the same setup.
      { source: "/integrations/openai", destination: "/docs/provider-integrations", permanent: true },
      { source: "/integrations/anthropic", destination: "/docs/provider-integrations", permanent: true },
      { source: "/integrations/opentelemetry", destination: "/docs/integrations", permanent: true },
      // Pages folded into the page that does the same job.
      { source: "/switch", destination: "/docs/switching", permanent: true },
      { source: "/tools/ai-cost-estimator", destination: "/tools/llm-price-comparison", permanent: true },
      // Product pages folded into the broader page that already covered them.
      { source: "/product/tool-calls", destination: "/product/trace-viewer", permanent: true },
      { source: "/product/llm-calls", destination: "/product/trace-viewer", permanent: true },
      { source: "/product/reports", destination: "/product/cost-dashboard", permanent: true },
      { source: "/product/lifecycle", destination: "/product/evaluation-engine", permanent: true },
      { source: "/blog/agentops-vs-uncoil", destination: "/compare/agentops", permanent: true },
      { source: "/blog/laminar-vs-uncoil", destination: "/compare", permanent: true },
      { source: "/blog/langwatch-vs-uncoil", destination: "/compare", permanent: true },
      { source: "/blog/latitude-vs-uncoil", destination: "/compare", permanent: true },
      { source: "/blog/newrelic-vs-uncoil", destination: "/compare", permanent: true },
      { source: "/blog/openobserve-vs-uncoil", destination: "/compare", permanent: true },
      { source: "/blog/parea-ai-vs-uncoil", destination: "/compare", permanent: true },
      { source: "/blog/portkey-vs-uncoil", destination: "/compare", permanent: true },
      { source: "/blog/vellum-vs-uncoil", destination: "/compare", permanent: true },
      { source: "/blog/whylabs-vs-uncoil", destination: "/compare", permanent: true },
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
