import assert from "node:assert/strict";
import test from "node:test";
import { breadcrumbJsonLd, fitDescription, fitTitle, fitTitleText, jsonLdString, kickerForPath, ogImageUrl, pageMetadata, parseOgParams, pageBreadcrumbJsonLd, docMetadata, articleJsonLd } from"./seo.ts";

test("short titles keep the brand suffix", () => {
  assert.equal(fitTitle("Pricing"), "Pricing");
  assert.equal(fitTitleText("Pricing"), "Pricing | Uncoil");
});

test("titles that only fit without the suffix drop it", () => {
  assert.deepEqual(fitTitle("Laminar vs Uncoil: Trace Compression vs Full Observability"), { absolute: "Laminar vs Uncoil: Trace Compression vs Full Observability" });
});

test("long titles are cut at a natural break and never pass 60 characters", () => {
  const long = "AI Observability Metrics That Matter: Latency, Cost, Quality, and Reliability";
  const fitted = fitTitle(long) as { absolute: string };
  assert.equal(fitted.absolute, "AI Observability Metrics That Matter");
  const noBreak = "Enterprise adoption of governed autonomous assistants across large regulated organizations";
  assert.ok((fitTitle(noBreak) as { absolute: string }).absolute.length <= 60);
});

test("descriptions land between 110 and 160 characters", () => {
  const short = fitDescription("Install the Python SDK.");
  assert.ok(short.length >= 110 && short.length <= 160, short);
  assert.ok(short.includes("Uncoil is AI agent tracing for developers."), short);
  const long = fitDescription("A ".repeat(120));
  assert.ok(long.length <= 160);
  const sentence = fitDescription("First sentence that explains the page in plain words and goes on for a while longer. Second sentence that keeps going and going past the limit for descriptions.");
  assert.ok(sentence.endsWith("."));
  assert.ok(sentence.length <= 160 && sentence.length >= 110);
});

test("breadcrumb positions start at 1 and item URLs are absolute", () => {
  const crumbs = breadcrumbJsonLd([
    { name: "Home", path: "/" },
    { name: "Blog", path: "/blog" },
  ]);
  assert.equal(crumbs["@type"], "BreadcrumbList");
  assert.deepEqual(crumbs.itemListElement, [
    { "@type": "ListItem", position: 1, name: "Home", item: "https://www.uncoil.dev/" },
    { "@type": "ListItem", position: 2, name: "Blog", item: "https://www.uncoil.dev/blog" },
  ]);
});

test("article headline stays within 110 characters without cutting a word or emoji", () => {
  const long = `${"Tracing agents ".repeat(7)}end 🚀🚀🚀🚀🚀🚀🚀🚀 and then some more words after`;
  const { headline } = articleJsonLd({ headline: long, description: "d", path: "/blog/x" });
  assert.ok(headline.length <= 110, headline);
  assert.ok(long.startsWith(headline), headline);
  assert.ok(/^\S.*\S$/u.test(headline) && !/[\ud800-\udbff]$/.test(headline), headline);
  assert.ok(long[headline.length] === " ", `cut inside a word: ${headline}`);
  assert.equal(articleJsonLd({ headline: "Short", description: "d", path: "/blog/x" }).headline, "Short");
});

test("article image and page URLs resolve to absolute production URLs", () => {
  const rel = articleJsonLd({ headline: "A", description: "d", path: "/blog/a", image: "/media/a.png" });
  assert.deepEqual(rel.image, ["https://www.uncoil.dev/media/a.png"]);
  assert.equal(rel.mainEntityOfPage["@id"], "https://www.uncoil.dev/blog/a");
  const abs = articleJsonLd({ headline: "A", description: "d", path: "https://www.uncoil.dev/blog/a", image: "https://cdn.example.com/a.png" });
  assert.deepEqual(abs.image, ["https://cdn.example.com/a.png"]);
  assert.equal(abs.mainEntityOfPage["@id"], "https://www.uncoil.dev/blog/a");
});

test("page breadcrumbs give a Home then page trail for contact, changelog and status", () => {
  for (const [name, path] of [["Contact", "/contact"], ["Changelog", "/changelog"], ["Status", "/status"]] as const) {
    assert.deepEqual(pageBreadcrumbJsonLd(name, path).itemListElement, [
      { "@type": "ListItem", position: 1, name: "Home", item: "https://www.uncoil.dev/" },
      { "@type": "ListItem", position: 2, name, item: `https://www.uncoil.dev${path}` },
    ]);
  }
});

test("JSON-LD output cannot close the surrounding script tag", () => {
  const out = jsonLdString({ name: "</script><script>alert(1)</script>" });
  assert.ok(!out.includes("</script"), out);
  assert.ok(!out.includes("<"), out);
  assert.deepEqual(JSON.parse(out), { name: "</script><script>alert(1)</script>" });
});

test("share-card kicker follows the route prefix", () => {
  assert.equal(kickerForPath("/blog/agent-tracing"), "Blog");
  assert.equal(kickerForPath("/docs/quickstart"), "Documentation");
  assert.equal(kickerForPath("/product/trace-viewer"), "Product");
  assert.equal(kickerForPath("/pricing"), "Pricing");
  assert.equal(kickerForPath("/compare/langfuse"), "Comparison");
  assert.equal(kickerForPath("/integrations/openai"), "Integration");
  assert.equal(kickerForPath("/glossary/span"), "Glossary");
  assert.equal(kickerForPath("/answers/what-is-agent-tracing"), "Answer");
  assert.equal(kickerForPath("/tools/token-counter"), "Free tool");
  assert.equal(kickerForPath("/changelog"), "Changelog");
  assert.equal(kickerForPath("/"), "AI agent observability");
  assert.equal(kickerForPath("/security"), "AI agent observability");
});

test("how-we-work statements each link to a page that exists", async () => {
  const { existsSync } = await import("node:fs");
  const { sections, notDoing } = await import("./how-we-work.ts");
  const statements = [...sections.flatMap((s) => s.items), ...notDoing];
  assert.ok(statements.length >= 8);
  for (const item of statements) {
    assert.ok(item.text.length > 0 && item.proof.label.length > 0);
    if (!item.proof.href.startsWith("/")) {
      assert.match(item.proof.href, /^https:\/\/github\.com\/Uncoil-dev\//);
      continue;
    }
    const path = item.proof.href.split("#")[0].replace(/^\//, "");
    const onDisk = path.startsWith("docs/") || existsSync(`src/app/(frontend)/${path}/page.tsx`);
    assert.ok(onDisk, `no page for ${item.proof.href}`);
  }
});

test("security page has the anchors how-we-work links to", async () => {
  const { readFileSync } = await import("node:fs");
  assert.match(readFileSync("src/components/marketing/security/data-path.tsx", "utf8"), /id="data"/);
  assert.match(readFileSync("src/components/marketing/security/your-data.tsx", "utf8"), /id="deletion"/);
});

test("footer and pricing page link to how-we-work", async () => {
  const { readFileSync } = await import("node:fs");
  assert.match(readFileSync("src/components/marketing/chrome/links.ts", "utf8"), /"\/how-we-work"/);
  assert.match(readFileSync("src/components/marketing/pricing/pricing-closing.tsx", "utf8"), /href="\/how-we-work"/);
});

test("blank share-card params fall back to the defaults instead of an empty card", () => {
  const blank = parseOgParams(new URLSearchParams("title=%20%20&kicker=&sub=%20"));
  assert.equal(blank.title, "Every agent run, on the record.");
  assert.equal(blank.kicker, "AI agent observability");
  assert.equal(blank.sub, undefined);
  assert.equal(blank.kind, "page");
});

test("share-card params round-trip from ogImageUrl and are trimmed to fit", () => {
  const url = new URL(ogImageUrl({ title: "  Pricing   plans ", kicker: "Pricing" }), "https://www.uncoil.dev");
  const card = parseOgParams(url.searchParams);
  assert.equal(card.title, "Pricing plans");
  assert.equal(card.kicker, "Pricing");
  assert.equal(parseOgParams(new URLSearchParams({ title: "x".repeat(300) })).title.length, 110);
});

test("page metadata carries canonical, Open Graph and X values with image alt text", () => {
  const meta = pageMetadata({ title: "Pricing", description: "Plans for teams that run AI agents in production and need traces, cost and alerts.", path: "/pricing" });
  assert.equal(meta.alternates?.canonical, "/pricing");
  assert.equal(meta.openGraph?.url, "/pricing");
  const image = (meta.openGraph?.images as Array<{ url: string; alt: string }>)[0];
  assert.equal(image.alt, "Pricing | Uncoil");
  assert.ok(image.url.startsWith("/og?title=Pricing"));
  assert.deepEqual((meta.twitter as { images: string[] }).images, [image.url]);
});

test("roadmap, startups and sample report pages emit a breadcrumb that starts at Uncoil and ends at the page", async () => {
  const { readFileSync } = await import("node:fs");
  const pages = [["roadmap", "/roadmap"], ["startups", "/startups"], ["health-report/sample", "/health-report/sample"]] as const;
  for (const [dir, path] of pages) {
    const src = readFileSync(`src/app/(frontend)/${dir}/page.tsx`, "utf8");
    assert.equal(src.match(/application\/ld\+json/g)?.length, 1, dir);
    assert.match(src, /breadcrumbJsonLd\(\[\{ name: "Uncoil", path: "\/" \}/, dir);
    assert.ok(src.includes(`path: "${path}" }])`), dir);
  }
});

test("docMetadata keeps noindex docs out of search and indexes the rest", () => {
  const page = { title: "Demo guide", alternates: { canonical: "/docs/demo" } };
  assert.equal(docMetadata({ noindex: false }, page).robots, undefined);
  assert.equal(docMetadata({ noindex: false }, page).alternates?.canonical, "/docs/demo");
  assert.deepEqual(docMetadata({ noindex: true }, page).robots, { index: false, follow: false });
});

test("docs article markup is a TechArticle that carries the page's last-updated date", () => {
  const doc = articleJsonLd({ headline: "CLI workflows", description: "d", path: "/docs/cli", type: "TechArticle", dateModified: "2026-12-01" });
  assert.equal(doc["@type"], "TechArticle");
  assert.equal(doc.dateModified, "2026-12-01");
  assert.equal(doc.mainEntityOfPage["@id"], "https://www.uncoil.dev/docs/cli");
  assert.equal(articleJsonLd({ headline: "Post", description: "d", path: "/blog/p" })["@type"], "Article");
});
