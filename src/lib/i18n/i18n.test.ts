import assert from "node:assert/strict";
import { register } from "node:module";
import test from "node:test";

// The dictionaries import "@/lib/app-links" and extensionless relative modules,
// which plain Node cannot resolve. A resolve hook stubs the alias and maps
// relative specifiers to their .ts files.
const hooks = `
  export async function resolve(specifier, context, next) {
    if (specifier === "@/lib/app-links") {
      return { url: "data:text/javascript," + encodeURIComponent("export const appHref = (p) => p;"), shortCircuit: true };
    }
    if (specifier.startsWith("./") && !/\\.[a-z]+$/.test(specifier)) {
      return next(specifier + ".ts", context);
    }
    return next(specifier, context);
  }`;
register("data:text/javascript," + encodeURIComponent(hooks));

const i18n = await import("./index.ts");
const { en } = await import("./en.ts");
const { de } = await import("./de.ts");
const { no } = await import("./no.ts");
const { getCopy, isLocale, localeFromPath, stripLocale, localizedPath, languageAlternates, locales } = i18n;

function flattenKeys(value: unknown, prefix = ""): string[] {
  if (Array.isArray(value)) return [prefix + "[]"];
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([k, v]) => flattenKeys(v, prefix ? `${prefix}.${k}` : k));
  }
  return [prefix];
}

test("getCopy returns the dictionary for each locale", () => {
  assert.equal(getCopy("en"), en);
  assert.equal(getCopy("no"), no);
  assert.equal(getCopy("de"), de);
});

test("isLocale accepts supported locales only", () => {
  for (const l of locales) assert.equal(isLocale(l), true);
  assert.equal(isLocale("fr"), false);
  assert.equal(isLocale(""), false);
});

test("localeFromPath falls back to en for unprefixed or unknown paths", () => {
  assert.equal(localeFromPath("/no/pricing"), "no");
  assert.equal(localeFromPath("/de"), "de");
  assert.equal(localeFromPath("/pricing"), "en");
  assert.equal(localeFromPath("/fr/pricing"), "en");
  assert.equal(localeFromPath("/"), "en");
});

test("stripLocale removes the prefix and keeps a root path", () => {
  assert.equal(stripLocale("/de/pricing"), "/pricing");
  assert.equal(stripLocale("/no"), "/");
  assert.equal(stripLocale("/pricing"), "/pricing");
});

test("localizedPath adds a prefix for non-English locales", () => {
  assert.equal(localizedPath("en", "/pricing"), "/pricing");
  assert.equal(localizedPath("no", "/pricing"), "/no/pricing");
  assert.equal(localizedPath("de", "/"), "/de");
  assert.equal(localizedPath("en", "/"), "/");
});

test("languageAlternates maps every language and x-default", () => {
  assert.deepEqual(languageAlternates("/pricing"), {
    en: "/pricing",
    nb: "/no/pricing",
    de: "/de/pricing",
    "x-default": "/pricing",
  });
});

test("de and no define exactly the keys of en", () => {
  const base = new Set(flattenKeys(en));
  for (const [name, dict] of [["de", de], ["no", no]] as const) {
    const keys = new Set(flattenKeys(dict));
    const missing = [...base].filter((k) => !keys.has(k));
    const extra = [...keys].filter((k) => !base.has(k));
    assert.deepEqual(missing, [], `${name} is missing keys`);
    assert.deepEqual(extra, [], `${name} has extra keys`);
  }
});

test("pricing table Free requests per minute matches the enforced ingest limit", async () => {
  const { ingestLimitPerMinute } = await import("../plan-limits.ts");
  const enforced = ingestLimitPerMinute("free", 6_000);
  for (const dict of [en, de, no]) {
    const rows = dict.pricing.compareGroups.flatMap((group) => [...group.rows]);
    const row = rows.find((r) => /minute|minutt/i.test(r[0]));
    assert.ok(row, "requests per minute row exists");
    assert.equal(Number(row[1].replace(/\D/g, "")), enforced);
  }
});

test("pricing comparison tables in every language match the plan config and enforced limits", async () => {
  const { plans } = await import("../pricing-plans.ts");
  const { dailySpanLimit, FREE_MAX_PROJECTS } = await import("../plan-limits.ts");
  const { planRetentionDays } = await import("../retention.ts");
  const digits = (cell: string) => Number(cell.replace(/\D/g, ""));
  for (const dict of [en, de, no]) {
    const { compareGroups, retentionCells } = dict.pricing;
    const [limits, people] = compareGroups;
    const cells = (rows: typeof limits.rows | typeof people.rows, index: number) => rows[index].slice(1, 4);
    assert.deepEqual(cells(limits.rows, 0).map(digits), plans.map((plan) => plan.spanLimit));
    assert.deepEqual(cells(limits.rows, 1).map((cell) => (/\d/.test(cell) ? digits(cell) : null)), plans.map((plan) => dailySpanLimit(plan.id)));
    assert.equal(cells(people.rows, 0)[0], String(FREE_MAX_PROJECTS));
    assert.deepEqual(cells(people.rows, 0).map((cell, i) => (/\d/.test(cell) ? cell : "Unlimited") === plans[i].projects), [true, true, true]);
    assert.deepEqual(cells(people.rows, 1), plans.map((plan) => plan.members));
    assert.deepEqual(cells(people.rows, 2).map(digits), plans.map((plan) => planRetentionDays(plan.id)));
    assert.deepEqual(retentionCells.map(digits), plans.map((plan) => planRetentionDays(plan.id)));
  }
});

test("pricing feature rows mark a plan as missing a feature only where the backend gates it", async () => {
  const { readFile } = await import("node:fs/promises");
  // Backend modules behind each "What you can do" row, in table order.
  const modules = [
    [], [], ["costs.ts"], ["datasets.ts", "evaluation.ts"], ["guardHalts.ts"], ["prompts.ts"],
    ["alertRules.ts"], [], ["experiments.ts"], ["comments.ts", "annotations.ts"], [],
  ];
  const gated = await Promise.all(modules.map(async (files) => {
    const sources = await Promise.all(files.map((file) => readFile(new URL(`../../../convex/${file}`, import.meta.url), "utf8").catch(() => "")));
    return sources.some((source) => /(planTier \?\? "free"\)|projectPlanTier\(project, [\w.()]+\)) === "free"/.test(source));
  }));
  for (const dict of [en, de, no]) {
    const rows = dict.pricing.compareGroups[2].rows;
    assert.equal(rows.length, modules.length);
    rows.forEach((row, i) => assert.equal(row.slice(1, 4).includes("—"), gated[i], `${row[0]} must show "—" only when gated`));
  }
});
