import assert from "node:assert/strict";
import { readFileSync, existsSync, globSync } from "node:fs";
import { test } from "node:test";

const app = "src/app/(frontend)";
const read = (path) => readFileSync(path, "utf8");

// Utility trees must carry noindex through a layout, not only robots.txt.
for (const dir of ["onboarding", "dashboard", "(auth)", "cloud", "forgot-password", "reset-password", "accept-invitation", "auth", "pricing/checkout", "admin"]) {
  test(`${dir} is noindex`, () => {
    const layout = `${app}/${dir}/layout.tsx`;
    assert.ok(existsSync(layout), `${layout} missing`);
    assert.match(read(layout), /noIndex/);
  });
}

// Unknown public URLs (docs, blog, product, use-case slugs) render the root not-found page.
test("the root not-found page is noindex and links public visitors to docs and blog", () => {
  const page = read(`${app}/not-found.tsx`);
  assert.match(page, /\.\.\.noIndex\b/);
  // The page's links are the "ways on" listed in its component.
  const ways = read("src/components/marketing/status/status-page.tsx");
  assert.match(page, /NotFoundPage/);
  for (const href of ["/", "/docs", "/blog"]) assert.ok(ways.includes(`href: "${href}"`), href);
});

// Unreleased homepage previews are internal: they live under /admin and check admin access.
test("homepage composer preview is admin-only, not a public page", () => {
  assert.ok(!existsSync(`${app}/alternative`), "/alternative must not be a public route");
  assert.match(read(`${app}/admin/composer/preview/page.tsx`), /requireLibraryAccess\("\/admin\/composer\/preview"\)/);
});

// Thin utility pages that are reachable but should not rank.
test("refer page is noindex", () => assert.match(read(`${app}/refer/page.tsx`), /\.\.\.noIndex\b/));

// Public pages must use the shared helper so canonical, Open Graph and X card values stay complete.
for (const file of ["changelog/page.tsx", "roadmap/page.tsx", "status/page.tsx", "privacy/page.tsx", "terms/page.tsx", "cookie-policy/page.tsx", "security/page.tsx", "contact/page.tsx", "integrations/page.tsx", "blog/page.tsx", "docs/page.tsx", "pricing/page.tsx", "product/[feature]/page.tsx", "use-cases/[slug]/page.tsx", "docs/[...slug]/page.tsx"]) {
  test(`${file} ships full social metadata`, () => assert.match(read(`${app}/${file}`), /pageMetadata\(/));
}

test("the tools hub description fits search results without trimming or padding", async () => {
  const { fitDescription } = await import("../src/lib/seo.ts");
  const description = read(`${app}/tools/page.tsx`).match(/description: "([^"]+)"/)[1];
  assert.equal(fitDescription(description), description);
});

test("the docs index description mentions one-prompt setup and fits search results", async () => {
  const { fitDescription } = await import("../src/lib/seo.ts");
  const description = read(`${app}/docs/page.tsx`).match(/description: "([^"]+)"/)[1];
  assert.match(description, /Claude Code, Cursor or Codex/);
  assert.equal(fitDescription(description), description);
});

test("root layout does not force a homepage og:url on every page", () => {
  assert.doesNotMatch(read(`${app}/layout.tsx`), /url: "\/",\s*\n\s*locale/);
});

test("the status description names only the regions that are open", async () => {
  const { UNCOIL_REGIONS } = await import("../src/lib/regions.ts");
  const description = read(`${app}/status/page.tsx`).match(/description: "([^"]+)"/)[1];
  for (const region of Object.values(UNCOIL_REGIONS)) {
    assert.equal(new RegExp(`\\b${region.shortName}\\b`).test(description), region.available, `${region.shortName} in "${description}"`);
  }
});

test("sitemap lists every public legal page", () => {
  const sitemap = read(`${app}/sitemap.ts`);
  for (const path of ["/privacy", "/terms", "/cookie-policy"]) assert.ok(sitemap.includes(path), path);
});

test("robots keeps API and private admin routes out of the crawl", () => {
  const robots = read("src/app/robots.ts");
  for (const path of ["/api/", "/admin/"]) assert.ok(robots.includes(`"${path}"`), path);
});

// A robots.txt block hides a page's noindex tag, so Google keeps the bare URL as
// "Indexed, though blocked by robots.txt". Noindex pages must stay crawlable.
test("robots does not block pages that carry noindex", () => {
  const robots = read("src/app/robots.ts");
  for (const path of ["/sign-in", "/sign-up", "/dashboard", "/onboarding", "/forgot-password", "/reset-password", "/accept-invitation", "/alternative", "/library", "/tracing-preview", "/uncoil-preview", "/operations-preview", "/health-report/r/", "/cloud/", "/dash"]) {
    assert.ok(!robots.includes(`"${path}"`) && !robots.includes(`"${path}/"`), `${path} is noindex, so robots.txt must not block it`);
  }
});

test("sitemap does not list URLs that redirect", () => {
  const sitemap = read(`${app}/sitemap.ts`);
  // /no and /de redirect to the English pages (see next.config.ts), so they must not be listed.
  assert.doesNotMatch(sitemap, /\["no", "de"\]/);
  assert.doesNotMatch(sitemap, /\/\$\{locale\}/);
});

test("copy-paste examples never point at the bare domain, which redirects", () => {
  for (const file of ["content/docs/api.mdoc", "content/docs/integrations.mdoc", "content/docs/agent-setup.mdoc", "src/components/marketing/company/code-tabs.tsx", "src/lib/seo-pages.ts", "README.md"]) {
    assert.doesNotMatch(read(file), /https?:\/\/uncoil\.dev/, `${file} uses https://uncoil.dev, which redirects; use www.uncoil.dev or eu.cloud.uncoil.dev`);
  }
});

// A stock OTLP HTTP exporter reads only the standard OTEL_* variables and uses the
// signal-specific traces endpoint exactly as given, so the snippet must name the full route.
function otlpEnv(source) {
  const block = source.match(/OTEL_EXPORTER_OTLP_[\s\S]*?(?=`)/)?.[0] ?? "";
  return Object.fromEntries(block.split("\n").map((line) => line.replace(/^export /, "").split(/=(.*)/s).slice(0, 2)).filter(([key]) => key));
}

for (const file of ["src/components/marketing/company/code-tabs.tsx", "src/lib/seo-pages.ts"]) {
  test(`${file} OpenTelemetry setup works with a stock OTLP HTTP exporter`, () => {
    const source = read(file);
    assert.doesNotMatch(source, /UNCOIL_OTLP/);
    const env = otlpEnv(source);
    assert.equal(new URL(env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT).pathname, "/api/otel");
    assert.equal(env.OTEL_EXPORTER_OTLP_PROTOCOL, "http/json");
    const [name, value] = decodeURIComponent(env.OTEL_EXPORTER_OTLP_HEADERS).split(/=(.*)/s);
    assert.equal(name, "Authorization");
    assert.match(value, /^Bearer uncoil_sk_live_/);
  });
}

test("old domain redirects keep the method for non-GET requests", () => {
  const proxy = read("src/proxy.ts");
  assert.match(proxy, /308/);
  assert.match(proxy, /cloud\\\.tracify\\\.tech/);
});

test("product pages link the demo at its final URL, not the redirecting /demo front door", () => {
  // /demo redirects twice before landing on /demo/project (see src/lib/app-links.ts).
  assert.doesNotMatch(read(`${app}/product/[feature]/page.tsx`), /["'`]\/demo["'`]/);
});

test("security.txt lists a contact, a future expiry and the canonical URL", () => {
  const file = read("public/.well-known/security.txt");
  assert.match(file, /^Contact: mailto:security@uncoil\.dev$/m);
  const expires = file.match(/^Expires: (.+)$/m)?.[1];
  assert.ok(expires, "Expires missing");
  assert.ok(Date.parse(expires) > Date.now(), "Expires must be in the future");
  assert.match(file, /^Canonical: https:\/\/www\.uncoil\.dev\/\.well-known\/security\.txt$/m);
});

test("integrations page lists LangGraph and makes no claims the SDKs cannot back", () => {
  const page = read("src/lib/integrations-list.ts");
  assert.match(page, /name: "LangGraph"/);
  assert.doesNotMatch(page, /OTel callback handler/);
  assert.doesNotMatch(page, /name: "PagerDuty"/);
});

test("the retired glossary redirects to live pages and nothing links to it", () => {
  const config = read("next.config.ts");
  assert.match(config, /source: "\/glossary\/:term\*", destination: "\/blog\/ai-agent-observability-complete-guide"/);
  assert.doesNotMatch(config, /destination: "\/glossary/);
  assert.ok(!existsSync(`${app}/glossary`), "glossary routes should be removed");
  for (const file of ["src/components/marketing/landing/nav-links.ts", "src/components/marketing/chrome/links.ts", "public/llms.txt", `${app}/sitemap.ts`]) {
    assert.doesNotMatch(read(file), /\/glossary/, `${file} still links the glossary`);
  }
});

test("blog redirects land on published posts", () => {
  const config = read("next.config.ts");
  const targets = [...config.matchAll(/destination: "\/blog\/([a-z0-9-]+)"/g)].map((m) => m[1]);
  assert.ok(targets.length > 20);
  for (const slug of new Set(targets)) {
    const file = `content/blog/${slug}.mdoc`;
    assert.ok(existsSync(file), `${slug} redirect target is missing`);
    assert.match(read(file), /^draft: false$/m, `${slug} redirect target is unpublished`);
  }
});

// A redirect into a noindexed or missing page throws away what the old URL had earned.
test("redirects into docs, tools and integrations land on live, indexed pages", () => {
  const config = read("next.config.ts");
  const integrations = read("src/lib/seo-pages.ts");
  for (const [, section, slug] of config.matchAll(/destination: "\/(docs|tools|integrations)\/([a-z0-9-]+)"/g)) {
    if (section === "docs") assert.ok(existsSync(`content/docs/${slug}.mdoc`), `/docs/${slug} redirect target is missing`);
    if (section === "tools") assert.ok(existsSync(`${app}/tools/${slug}`), `/tools/${slug} redirect target is missing`);
    if (section === "integrations") {
      // Integration pages are indexed only when they carry a troubleshooting section.
      const start = integrations.indexOf(`slug: "${slug}",`);
      assert.ok(start >= 0, `/integrations/${slug} redirect target is missing`);
      const next = integrations.indexOf("\n  {\n    slug:", start);
      assert.match(integrations.slice(start, next < 0 ? undefined : next), /troubleshooting:/, `/integrations/${slug} is noindex`);
    }
  }
});

test("answer redirects point away from removed answers", () => {
  const index = read("src/lib/answers/index.ts");
  const entrySlugs = [...index.matchAll(/from "\.\/entries\/([a-z0-9-]+)"/g)].map((m) => m[1]);
  const coreSlugs = [...read("src/lib/answers/core.ts").matchAll(/slug: "([a-z0-9-]+)"/g)].map((m) => m[1]);
  const live = new Set([...entrySlugs, ...coreSlugs].map((slug) => `/answers/${slug}`));
  const config = read("next.config.ts");
  for (const [, source, destination] of config.matchAll(/source: "(\/answers\/[a-z0-9-]+)", destination: "([^"]+)"/g)) {
    assert.ok(!live.has(source), `${source} is still an answer page but redirects`);
    if (destination.startsWith("/answers/")) assert.ok(live.has(destination), `${destination} is not a live answer`);
  }
});

// Search results cut titles past 60 characters and descriptions past 160. pageMetadata trims silently,
// so the written copy must already fit rather than rely on being cut mid-thought.
test("static page titles and descriptions passed to pageMetadata fit search results as written", () => {
  const tooLong = [];
  for (const file of globSync(`${app}/**/page.tsx`)) {
    const source = read(file);
    if (!source.includes("pageMetadata(")) continue;
    for (const [, text] of source.matchAll(/\bdescription:\s*"((?:[^"\\]|\\.)*)"/g)) if (text.length > 160) tooLong.push(`${file}: description (${text.length}) ${text.slice(0, 50)}`);
    for (const [, text] of source.matchAll(/\btitle:\s*"((?:[^"\\]|\\.)*)"/g)) if (text.length > 60) tooLong.push(`${file}: title (${text.length}) ${text}`);
  }
  assert.deepEqual(tooLong, []);
});

// Every public page that is not a noindex utility route needs the full Open Graph and X card set.
test("home and root metadata carry an og:image and a large X card", () => {
  for (const file of [`${app}/page.tsx`, "src/components/site-root.tsx"]) {
    const source = read(file);
    assert.match(source, /openGraph:[\s\S]*images:/, file);
    assert.match(source, /twitter:\s*\{\s*card: "summary_large_image"[\s\S]*images:/, file);
  }
});

test("pageMetadata always returns og:image and twitter image values", async () => {
  const { pageMetadata } = await import("../src/lib/seo.ts");
  const meta = pageMetadata({ title: "A page", description: "Short.", path: "/x" });
  assert.ok(meta.openGraph.images.length > 0);
  assert.equal(meta.twitter.card, "summary_large_image");
  assert.ok(meta.twitter.images.length > 0);
});

// Google already ranks the complete guide for "AI agent observability". Other pages own their own
// intent instead of repeating that phrase, so they do not compete with the guide or each other.
test("only the home page and the complete guide target the AI agent observability head term", () => {
  for (const file of ["blog/page.tsx", "about/page.tsx", "answers/page.tsx", "compare/[slug]/page.tsx"]) {
    const titles = [...read(`${app}/${file}`).matchAll(/\btitle:\s*[`"]([^`"]*)[`"]/g)].map((m) => m[1]);
    assert.ok(titles.length > 0, file);
    for (const title of titles) assert.doesNotMatch(title, /ai agent observability/i, `${file}: ${title}`);
  }
});

test("comparison pages are titled for the 'alternative' searches people make", () => {
  const page = read(`${app}/compare/[slug]/page.tsx`);
  assert.match(page, /title: `\$\{c\.name\} alternative: Uncoil vs \$\{c\.name\}`/);
  assert.match(page, /description: `Looking for a \$\{c\.name\} alternative\?/);
  assert.match(page, /\{`\$\{c\.name\} alternative`\}/);
});

// "langfuse alternative free" and "langsmith alternative free" are the common follow-up searches.
test("the Langfuse and LangSmith comparisons answer the free-alternative searches", () => {
  const source = read("src/lib/seo-pages.ts");
  const block = (slug) => source.slice(source.indexOf(`slug: "${slug}"`), source.indexOf("asOf:", source.indexOf(`slug: "${slug}"`)));
  assert.match(block("langfuse"), /q: "Is there a free Langfuse alternative\?"/);
  assert.match(block("langsmith"), /q: "Is there a free LangSmith alternative\?"/);
  assert.match(block("langsmith"), /q: "Can I trace LangGraph without LangSmith\?"/);
});

test("every product page has a search title that says what it does, not a bare feature name", async () => {
  const { productFeatureSlugs } = await import("../src/lib/product-features.ts");
  const source = read(`${app}/product/[feature]/page.tsx`);
  const block = source.match(/const seoTitles[^=]*=\s*\{([\s\S]*?)\};/)[1];
  for (const slug of productFeatureSlugs) assert.match(block, new RegExp(`"?${slug}"?:\\s*"[^"]{25,60}"`), slug);
});

// A link to a draft post hits a redirect at best, so app code links only to published posts.
test("app links to blog posts point at published posts", () => {
  const stale = [];
  for (const file of globSync("src/**/*.{ts,tsx}")) {
    if (/\.test\.tsx?$/.test(file)) continue;
    for (const [, slug] of read(file).matchAll(/"\/blog\/([a-z0-9-]+)"/g)) {
      const post = `content/blog/${slug}.mdoc`;
      if (!existsSync(post) || !/^draft: false$/m.test(read(post))) stale.push(`${file}: ${slug}`);
    }
  }
  assert.deepEqual(stale, []);
});

// People search "<framework> tracing", not "trace <framework>". Each indexed integration page leads
// with that phrase, and the LangGraph and OpenAI Agents SDK pages answer the follow-up searches
// ("without LangSmith", turning off OpenAI's own trace export).
test("indexed integration pages are titled '<framework> tracing' and answer the follow-up searches", () => {
  const source = read("src/lib/seo-pages.ts");
  const entry = (slug) => source.slice(source.indexOf(`slug: "${slug}"`), source.indexOf("\n  },\n", source.indexOf(`slug: "${slug}"`)));
  const expected = { langgraph: "LangGraph", "openai-agents-sdk": "OpenAI Agents SDK", crewai: "CrewAI", "pydantic-ai": "Pydantic AI", "vercel-ai-sdk": "Vercel AI SDK", autogen: "AutoGen" };
  for (const [slug, name] of Object.entries(expected)) {
    const title = entry(slug).match(/\btitle: "([^"]+)"/)[1];
    assert.ok(title.startsWith(`${name} tracing`), `${slug}: ${title}`);
    assert.ok(title.length <= 60, slug);
    assert.match(entry(slug).match(/\banswer: "([^"]+)"/)[1], new RegExp(`^For ${name} tracing|^${name} tracing`), slug);
  }
  assert.match(entry("langgraph"), /title: "LangGraph tracing without LangSmith"/);
  assert.match(entry("langgraph"), /q: "Do I need LangSmith to trace LangGraph\?"/);
  assert.match(entry("openai-agents-sdk"), /set_tracing_disabled\(True\)/);
});
