import { expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { answers } from "./answers";
import { getPublicDocs } from "./markdoc-docs";
import { integrationGuides, KEY_STEP } from "./integration-guides";
import { plans } from "./pricing-plans";
import { comparisons, formatLastChecked, integrationPages, isIndexedIntegration, uncoilPlans } from "./seo-pages";

test("every comparison has a valid lastChecked date", () => {
  for (const c of comparisons) {
    expect(c.lastChecked ?? "", c.slug).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const d = new Date(`${c.lastChecked}T00:00:00Z`);
    expect(Number.isNaN(d.getTime()), c.slug).toBe(false);
    expect(d.toISOString().slice(0, 10)).toBe(c.lastChecked);
  }
});

test("comparisons that state a vendor's license or hosting model cite a source", () => {
  for (const c of comparisons) {
    const text = JSON.stringify([c.oneLine, c.theirs, c.rows]);
    if (!/licen[sc]e|open[- ]source|source-available/i.test(text)) continue;
    expect(c.sources?.length ?? 0, c.slug).toBeGreaterThan(0);
    for (const s of c.sources ?? []) expect(s.href, c.slug).toMatch(/^https:\/\//);
  }
});

test("compare pages quote the plans from the pricing page", () => {
  for (const plan of plans) {
    const row = uncoilPlans.find((p) => p.name === plan.name);
    expect(row?.includes, plan.name).toContain(`${plan.spans} spans a month, ${plan.retention} of history`);
  }
});

test("formatLastChecked returns month and year", () => {
  expect(formatLastChecked("2026-11-07")).toBe("November 2026");
});

test("integration page slugs are unique across hand-written pages and setup guides", () => {
  const slugs = integrationPages.map((p) => p.slug);
  const dupes = slugs.filter((s, i) => slugs.indexOf(s) !== i);
  expect(dupes).toEqual([]);
  for (const guide of integrationGuides) expect(slugs, guide.slug).toContain(guide.slug);
});

test("llms.txt links each indexed integration page once and leaves out the noindexed ones", () => {
  const llms = readFileSync(new URL("../../public/llms.txt", import.meta.url), "utf8");
  for (const page of integrationPages) {
    const link = `(https://www.uncoil.dev/integrations/${page.slug})`;
    expect(llms.split(link).length - 1, page.slug).toBe(isIndexedIntegration(page) ? 1 : 0);
  }
});

test("llms.txt links every comparison page once", () => {
  const llms = readFileSync(new URL("../../public/llms.txt", import.meta.url), "utf8");
  for (const c of comparisons) {
    const link = `(https://www.uncoil.dev/compare/${c.slug})`;
    expect(llms.split(link).length - 1, c.slug).toBe(1);
  }
});

test("llms.txt links every answer page once", () => {
  const llms = readFileSync(new URL("../../public/llms.txt", import.meta.url), "utf8");
  for (const answer of answers) {
    const link = `(https://www.uncoil.dev/answers/${answer.slug})`;
    expect(llms.split(link).length - 1, answer.slug).toBe(1);
  }
});

test("llms.txt links every public docs page", () => {
  const llms = readFileSync(new URL("../../public/llms.txt", import.meta.url), "utf8");
  for (const doc of getPublicDocs()) expect(llms, doc.slug).toContain(`(https://www.uncoil.dev/docs/${doc.slug})`);
});

test("every setup guide has a title and at least one step with code and a language", () => {
  for (const guide of integrationGuides) {
    expect(guide.title.trim(), guide.slug).not.toBe("");
    const withCode = (guide.steps ?? []).filter((s) => s.code?.trim());
    expect(withCode.length, guide.slug).toBeGreaterThan(0);
    for (const step of withCode) expect(step.language, `${guide.slug}: ${step.title}`).toBeDefined();
  }
});

test("setup guides put observe under the framework's tool decorator, or the tool call is not recorded", () => {
  const code = [...integrationPages, ...integrationGuides].flatMap((page) => [page.code, ...(page.steps ?? []).map((s) => s.code ?? "")]);
  const traced = code.flatMap((text) => text.match(/@uncoil\.observe\(type="tool"[^\n]*\n[^\n]*/g) ?? []);
  expect(traced.length).toBeGreaterThan(2);
  for (const lines of traced) expect(lines).toMatch(/\n(async )?def /);
});

test("the shared key step uses the placeholder live key prefix, not a real key", () => {
  expect(KEY_STEP.code).toContain('UNCOIL_API_KEY="uncoil_sk_live_..."');
});

test("Python integration pages that promise model calls record them in their code", () => {
  for (const page of integrationPages) {
    if (page.language !== "python" || !page.captures.some((c) => /(model|anthropic) calls?/i.test(c))) continue;
    const code = [page.code, ...(page.steps ?? []).filter((s) => s.language === "python").map((s) => s.code ?? "")].join("\n");
    // A framework hook records the model calls itself; adding init() as well would record each call twice.
    expect(code, page.slug).toMatch(/uncoil\.(init|llamaindex_instrument|smolagents_callback)\(|callbacks=\[UncoilCallback\(\)\]/);
  }
});

test("the Gemini guide starts with the wrapper for Google's own library", () => {
  const guide = integrationGuides.find((g) => g.slug === "google-gemini")!;
  const code = (guide.steps ?? []).find((s) => s.language === "python")?.code ?? "";
  for (const text of [guide.code, code]) expect(text).toMatch(/uncoil\.wrap_google_genai\(genai\.Client\(\)\)[^]*uncoil\.flush\(\)/);
  expect(code).toMatch(/@uncoil\.observe\(type="tool"\)[^]*@uncoil\.trace_agent\(/);
});

test("the shared key step has a line for Windows PowerShell", () => {
  expect(KEY_STEP.code).toContain('$env:UNCOIL_API_KEY="uncoil_sk_live_..."');
});

test("Python integration pages only call functions the Python SDK defines", () => {
  const sdk = readFileSync("packages/python-sdk/src/uncoil/__init__.py", "utf8");
  for (const page of integrationPages) {
    const code = [page.code, ...(page.steps ?? []).map((s) => s.code ?? ""), ...(page.troubleshooting ?? []).map((t) => t.code ?? "")].join("\n");
    if (page.language !== "python") continue;
    for (const [, name] of code.matchAll(/\buncoil\.([a-z_]+)\(/g)) {
      expect(sdk, `${page.slug}: uncoil.${name}`).toMatch(new RegExp(`^((def|class) ${name}\\b|from \\.\\S* import .*\\b${name}\\b)`, "m"));
    }
  }
});

test("each integration error is listed once and comes with a cause, a fix and what Uncoil shows", () => {
  const entries = integrationPages.flatMap((p) => (p.troubleshooting ?? []).map((t) => ({ slug: p.slug, ...t })));
  expect(entries.length).toBeGreaterThan(0);
  const errors = entries.map((e) => e.error);
  expect(errors.filter((e, i) => errors.indexOf(e) !== i)).toEqual([]);
  for (const e of entries) {
    for (const field of [e.error, e.cause, e.fix, e.inUncoil]) expect(field.trim(), e.slug).not.toBe("");
    if (e.code) {
      expect(e.code.trim(), e.error).not.toBe("");
      // The code panel falls back to the page language, which can differ from the snippet's.
      expect(["python", "typescript", "bash"], e.error).toContain(e.language);
    }
  }
});

test("runtime cards on the integrations page name only runtimes the SDKs and guides cover", () => {
  const page = readFileSync("src/lib/integrations-list.ts", "utf8");
  const card = (name: string) => page.match(new RegExp(`name: "${name}", description: "([^"]*)"`))?.[1] ?? "";
  const shipped = [...integrationPages, ...integrationGuides].map((g) => JSON.stringify(g)).join(" ");
  const python = card("Python");
  expect(python).not.toBe("");
  for (const framework of ["FastAPI", "Flask"]) {
    if (python.includes(framework)) expect(shipped, framework).toContain(framework);
  }
  expect(card("Next.js")).not.toBe("");
  if (/middleware/i.test(card("Next.js"))) expect(shipped).toMatch(/Next\.js middleware/i);
});

test("compare pages describe Uncoil as open source, matching the MIT license", () => {
  const license = readFileSync("LICENSE", "utf8");
  expect(license).toMatch(/^MIT License/);
  const sections = readFileSync("src/components/marketing/compare/compare-sections.tsx", "utf8");
  for (const text of [JSON.stringify(comparisons), sections]) {
    expect(text).not.toMatch(/not open source|managed only|No; SDKs and docs are public/i);
  }
  for (const c of comparisons) {
    for (const [label, , ours] of c.rows) {
      if (/^(open source|source)$/i.test(label)) expect(ours).toMatch(/MIT/);
    }
  }
});

test("compare rows describe Uncoil alerts with the channels on the pricing page", () => {
  const paid = plans.find((p) => p.id === "pro")?.features.find((f) => /alerts/i.test(f)) ?? "";
  expect(paid).toMatch(/email/i);
  expect(paid).toMatch(/slack/i);
  const rows = comparisons.flatMap((c) => c.rows.filter(([label]) => /^alerts?$/i.test(label)).map(([, , ours]) => [c.slug, ours] as const));
  expect(rows.length).toBeGreaterThan(0);
  for (const [slug, ours] of rows) {
    expect(ours, slug).toMatch(/email/i);
    expect(ours, slug).toMatch(/slack/i);
    if (!/webhook/i.test(paid)) expect(ours, slug).not.toMatch(/webhook/i);
  }
});

test("the Next.js guide shows what init() needs: the next.config line and one call at startup in instrumentation.ts", () => {
  const code = integrationGuides.find((g) => g.slug === "nextjs")?.steps?.map((step) => step.code ?? "").join("\n");
  expect(code).toMatch(/serverExternalPackages: \["@uncoil\.dev\/sdk", "openai", "@anthropic-ai\/sdk"\]/);
  expect(code).toMatch(/\/\/ instrumentation\.ts\nexport async function register\(\)[\s\S]*NEXT_RUNTIME === "nodejs"[\s\S]*await init\(\)\.ready;/);
});

test("AI SDK samples build in a new Next.js app with the published SDK", () => {
  // Before SDK 0.9.0 the return type of uncoilMiddleware() does not fit wrapLanguageModel, so a sample without the cast fails `next build`.
  const samples = integrationPages.flatMap((p) => [p.code, ...(p.steps ?? []).map((s) => s.code)]).filter((c) => c?.includes("middleware: uncoilMiddleware("));
  expect(samples.length).toBeGreaterThan(0);
  for (const code of samples) expect(code).toMatch(/middleware: uncoilMiddleware\([^)]*\) as never/);
  // A new Next.js app has cacheComponents on, and then a route that sets `runtime` stops the build.
  const next = integrationPages.find((p) => p.slug === "nextjs");
  expect([next?.code, ...(next?.steps ?? []).map((s) => s.code)].join("\n")).not.toContain("export const runtime");
});

test("setup guides name models a new reader can still call, and install what they import", () => {
  // Shut down, closed to new users or shut down on January 14, 2027, from each provider's deprecation page.
  const gone = /"(?:(?:openai[:/])?gpt-4(?:o|\.1)(?:-mini)?|llama-3\.3-70b-versatile|llama-3\.1-8b-instant|deepseek-(?:chat|reasoner)|gemini-(?:1|2)\.[^"]*|anthropic\/claude-sonnet-4-5)"/;
  for (const page of integrationPages) {
    const code = [page.code, ...(page.steps ?? []).map((s) => s.code)].join("\n");
    expect(code.match(gone)?.[0], page.slug).toBeUndefined();
    if (code.includes("from google import genai")) expect(code, page.slug).toMatch(/pip install .*google-genai/);
  }
});
