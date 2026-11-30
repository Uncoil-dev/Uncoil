import { expect, test } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { integrationGuides, KEY_STEP } from "./integration-guides";
import { plans } from "./pricing-plans";
import { comparisons, formatLastChecked, integrationPages, switchFaq, uncoilPlans } from "./seo-pages";

test("every comparison has a valid lastChecked date", () => {
  for (const c of comparisons) {
    expect(c.lastChecked ?? "", c.slug).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const d = new Date(`${c.lastChecked}T00:00:00Z`);
    expect(Number.isNaN(d.getTime()), c.slug).toBe(false);
    expect(d.toISOString().slice(0, 10)).toBe(c.lastChecked);
  }
});

test("compare and switch pages quote the plans from the pricing page", () => {
  const [free, pro, team] = plans;
  const cost = switchFaq.find((f) => f.q === "What does it cost?")?.a ?? "";
  expect(cost).toContain(`Free for ${free.spans} spans a month`);
  expect(cost).toContain(`Pro is a flat $${pro.monthly} and Team a flat $${team.monthly}`);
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

test("llms.txt links every integration page once", () => {
  const llms = readFileSync(new URL("../../public/llms.txt", import.meta.url), "utf8");
  for (const page of integrationPages) {
    const link = `(https://www.uncoil.dev/integrations/${page.slug})`;
    expect(llms.split(link).length - 1, page.slug).toBe(1);
  }
});

test("every setup guide has a title and at least one step with code and a language", () => {
  for (const guide of integrationGuides) {
    expect(guide.title.trim(), guide.slug).not.toBe("");
    const withCode = (guide.steps ?? []).filter((s) => s.code?.trim());
    expect(withCode.length, guide.slug).toBeGreaterThan(0);
    for (const step of withCode) expect(step.language, `${guide.slug}: ${step.title}`).toBeDefined();
  }
});

test("the shared key step uses the placeholder live key prefix, not a real key", () => {
  expect(KEY_STEP.code).toContain('UNCOIL_API_KEY="uncoil_sk_live_..."');
});

test("claude-code guide install commands match the plugin docs", () => {
  const docsUrl = new URL("../../content/docs/claude-plugin.mdoc", import.meta.url);
  const guide = integrationGuides.find((g) => g.slug === "claude-code");
  expect(guide).toBeDefined();
  if (!existsSync(docsUrl)) return;
  const docs = readFileSync(docsUrl, "utf8");
  const lines = (guide?.steps ?? []).slice(0, 3).flatMap((s) => (s.code ?? "").split("\n"));
  expect(lines.length).toBeGreaterThan(0);
  for (const line of lines) expect(docs, line).toContain(line);
});
