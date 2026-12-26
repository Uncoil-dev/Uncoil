import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { plans } from "./pricing-plans.ts";
import { FREE_MAX_SPAN_BYTES, memberLimit, memberLimitMessage, seatCounterLabel, planChangeRows, trimOversizedSpan, dailySpanLimit, FREE_DAILY_SPAN_LIMIT, dayLimitComesFirst, dayUsageLevel, dayUsageSentence, FREE_MAX_PROJECTS, ingestLimitPerMinute, secondsUntilNextDay, enforcedSpanLimit, usageLevel, monthKey, planLimitMessage, secondsUntilNextMonth, shouldWarnAboutUsage, PAID_GRACE, usageSentence, splitUpgradeUrl, AI_CHECK_LIMIT_MESSAGE } from "./plan-limits.ts";

test("free stops at its limit, Pro and Team at their limit plus 10%", () => {
  assert.equal(enforcedSpanLimit("free"), 50_000);
  assert.equal(enforcedSpanLimit("pro"), 220_000);
  assert.equal(enforcedSpanLimit("team"), 1_100_000);
  for (const tier of ["enterprise", undefined, "unknown"]) assert.equal(enforcedSpanLimit(tier), null);
});

test("usage level walks ok, warn, over, blocked", () => {
  assert.equal(usageLevel(159_999, "pro"), "ok");
  assert.equal(usageLevel(160_000, "pro"), "warn");
  assert.equal(usageLevel(200_000, "pro"), "over");
  assert.equal(usageLevel(219_999, "pro"), "over");
  assert.equal(usageLevel(220_000, "pro"), "blocked");
  assert.equal(usageLevel(49_999, "free"), "warn");
  assert.equal(usageLevel(50_000, "free"), "blocked");
  assert.equal(usageLevel(9e9, "enterprise"), "ok");
});

test("month key uses UTC and pads the month", () => {
  assert.equal(monthKey(new Date("2026-01-31T23:59:59Z")), "2026-01");
  assert.equal(monthKey(new Date("2026-12-01T00:00:00Z")), "2026-12");
});

test("seconds until reset count to the first of next month, across year end", () => {
  assert.equal(secondsUntilNextMonth(new Date("2026-10-31T23:59:00Z")), 60);
  assert.equal(secondsUntilNextMonth(new Date("2026-12-31T23:00:00Z")), 3600);
  assert.equal(secondsUntilNextMonth(new Date("2026-10-01T00:00:00Z")), 31 * 86400);
});

test("message names the limit", () => {
  assert.match(planLimitMessage(10_000), /10,000 free spans/);
  assert.match(planLimitMessage(550_000, "pro"), /all 550,000 spans/);
});

test("free is held to 2 projects, 300 requests a minute and a daily cap of 10,000 spans", () => {
  assert.equal(FREE_MAX_PROJECTS, 2);
  assert.equal(ingestLimitPerMinute("free", 6_000), 300);
  assert.equal(ingestLimitPerMinute(undefined, 6_000), 300);
  assert.equal(ingestLimitPerMinute("pro", 6_000), 6_000);
  assert.equal(dailySpanLimit("free"), 10_000);
  assert.equal(dailySpanLimit("pro"), null);
});

test("seconds until the next day count to UTC midnight", () => {
  assert.equal(secondsUntilNextDay(new Date("2026-10-31T23:59:00Z")), 60);
});

test("oversized Free spans are trimmed, not refused", () => {
  const big = "x".repeat(300_000);
  const { span, trimmed } = trimOversizedSpan<Record<string, unknown>>({ spanId: "s1", input: big, output: { text: big }, metadata: { a: 1 } });
  assert.equal(trimmed, true);
  assert.ok((span.input as string).length < 70_000);
  assert.match(span.output as string, /trimmed by Uncoil/);
  assert.equal((span.metadata as Record<string, unknown>).uncoilTrimmed, true);
  assert.equal((span.metadata as Record<string, unknown>).a, 1);
  const small = { spanId: "s2", input: "hi" };
  assert.equal(trimOversizedSpan(small).span, small);
});

test("usage warning is sent once a month, for Free only, from 80%", () => {
  assert.equal(shouldWarnAboutUsage(39_999, "free", undefined, "2026-11"), false);
  assert.equal(shouldWarnAboutUsage(40_000, "free", undefined, "2026-11"), true);
  assert.equal(shouldWarnAboutUsage(45_000, undefined, undefined, "2026-11"), true);
  assert.equal(shouldWarnAboutUsage(42_000, "free", "2026-11", "2026-11"), false);
  assert.equal(shouldWarnAboutUsage(42_000, "free", "2026-10", "2026-11"), true);
  assert.equal(shouldWarnAboutUsage(450_000, "pro", undefined, "2026-11"), false);
});

test("limit messages and responses point to the pricing page", () => {
  assert.match(planLimitMessage(10_000), /uncoil\.dev\/pricing/);
  assert.match(planLimitMessage(550_000, "pro"), /uncoil\.dev\/pricing/);
});

test("the plans-and-limits docs table quotes the numbers the code enforces", () => {
  const [free] = plans;
  const fmt = (n: number) => n.toLocaleString("en-US");
  const doc = readFileSync(new URL("../../content/docs/plans-and-limits.mdoc", import.meta.url), "utf8");
  const row = (label: string) => doc.split("\n").find((line) => line.startsWith(`| ${label} |`))?.split("|").slice(2, 5).map((cell) => cell.trim());
  assert.deepEqual(row("Spans per month"), plans.map((plan) => fmt(plan.spanLimit)));
  assert.deepEqual(row("Spans per day"), [fmt(FREE_DAILY_SPAN_LIMIT), "No daily cap", "No daily cap"]);
  assert.deepEqual(row("Projects"), plans.map((plan) => plan.projects));
  assert.deepEqual(row("Members"), plans.map((plan) => plan.members));
  assert.deepEqual(row("History"), plans.map((plan) => plan.retention));

  assert.equal(String(FREE_MAX_PROJECTS), free.projects);
});

test("every 'N spans a month' in the shipped copy names a real plan limit", () => {
  const allowed = new Set(plans.flatMap((plan) => [plan.spanLimit.toLocaleString("en-US"), plan.spans]));
  const files = [
    "../../README.md",
    "./seo.ts",
    "./i18n/en.ts",
    "../app/(frontend)/startups/page.tsx",
    "../components/marketing/feature/feature-page.tsx",
    "../components/marketing/pricing/pricing-closing.tsx",
    "../components/marketing/pricing/pricing-top.tsx",
  ];
  let found = 0;
  for (const file of files) {
    const text = readFileSync(new URL(file, import.meta.url), "utf8");
    for (const match of text.matchAll(/(\d[\d,]*k?)\s+(?:free\s+)?spans (?:a|per) month/gi)) {
      found++;
      assert.ok(allowed.has(match[1]), `${file} says "${match[0]}", which is not a plan limit`);
    }
  }
  assert.ok(found >= 5);
});

test("the pricing compare table agrees with the enforced daily cap, request rate and buffer", () => {
  const text = readFileSync(new URL("./i18n/en.ts", import.meta.url), "utf8");
  const fmt = (n: number) => n.toLocaleString("en-US");
  assert.ok(text.includes(`["Spans per day", "${fmt(FREE_DAILY_SPAN_LIMIT)}"`));
  assert.ok(text.includes(`["Requests per minute", "${ingestLimitPerMinute("free", 6_000)}", "6,000"`));
  const buffer = `${Math.round(PAID_GRACE * 100)}% buffer`;
  assert.ok(text.includes(`"${buffer}, then stops", "${buffer}, then stops"`));
  assert.ok(text.includes(`Free stops saving new data at ${fmt(plans[0].spanLimit)} spans a month, or ${fmt(FREE_DAILY_SPAN_LIMIT)} in one day. Pro and Team get a ${buffer}`));
});

test("member limits follow the best plan in the workspace and count open invitations", () => {
  assert.equal(memberLimit([]), 2);
  assert.equal(memberLimit(["free", undefined]), 2);
  assert.equal(memberLimit(["free", "pro"]), 3);
  assert.equal(memberLimit(["pro", "team"]), 10);
  assert.equal(memberLimit(["free", "enterprise"]), null);
  for (const plan of plans) assert.equal(memberLimit([plan.id]), Number(plan.members));
  // Free with its owner and one invite is full; Pro with two seats taken can still invite.
  assert.equal(memberLimitMessage(2, 1), null);
  assert.equal(memberLimitMessage(2, 2), "Your plan allows 2 members. Upgrade to invite more people.");
  assert.equal(memberLimitMessage(1, 1), "Your plan allows 1 member. Upgrade to invite more people.");
  assert.equal(memberLimitMessage(3, 2), null);
  assert.equal(memberLimitMessage(3, 3), "Your plan allows 3 members. Upgrade to invite more people.");
  assert.equal(memberLimitMessage(null, 500), null);
});

test("usageSentence states used of included, the reset date and what happens at the cap", () => {
  const now = new Date(Date.UTC(2026, 11, 9));
  assert.equal(
    usageSentence(12_400, "free", now),
    "12,400 of 50,000 spans used this month. Resets Jan 1. Free never charges you: new data pauses at the limit.",
  );
  const pro = usageSentence(1, "pro", now);
  assert.match(pro, /^1 of 200,000 spans used this month\. Resets Jan 1\./);
  assert.match(pro, /pauses at 220,000/);
  assert.equal(usageSentence(5, "enterprise", now), "5 spans used this month. Enterprise has no monthly span cap.");
});

test("the rate limits page quotes the numbers each route enforces", async () => {
  const limits = await import("./rate-limits.ts");
  const source = (path: string) => readFileSync(new URL(`../app/(frontend)/api/${path}`, import.meta.url), "utf8");
  const ingest = source("ingest/route.ts");
  const otel = source("otel/route.ts");
  for (const route of [ingest, otel]) assert.match(route, new RegExp(`\\?\\? ${limits.PAID_INGEST_PER_MINUTE.toLocaleString("en-US").replace(",", "_")}\\)`));
  const bodyBytes = (route: string) => (route.match(/MAX_BODY_BYTES = ([\d *]+);/)?.[1] ?? "0").split("*").reduce((product, part) => product * Number(part), 1);
  assert.equal(bodyBytes(ingest), limits.INGEST_BODY_MB * 1024 * 1024);
  assert.equal(bodyBytes(otel), limits.OTLP_BODY_MB * 1024 * 1024);
  assert.match(source("v1/fixes/route.ts"), new RegExp(`WRITES_PER_MINUTE = ${limits.FIX_WRITES_PER_MINUTE};[\\s\\S]*READS_PER_MINUTE = ${limits.FIX_READS_PER_MINUTE};`));
  assert.match(source("v1/fixes/check/route.ts"), new RegExp(`CHECKS_PER_MINUTE = ${limits.FIX_CHECKS_PER_MINUTE};`));
  const ask = source("projects/[projectId]/runs/[runId]/ask/route.ts");
  assert.match(ask, new RegExp(`"UNCOIL_ASK_AI_PER_MINUTE", ${limits.ASK_AI_PER_MINUTE}\\)`));
  assert.match(ask, new RegExp(`"UNCOIL_ASK_AI_PER_DAY", ${limits.ASK_AI_PER_DAY}\\)`));
  const assistant = source("assistant/route.ts");
  assert.match(assistant, new RegExp(`"UNCOIL_ASSISTANT_ACTIONS_PER_MINUTE", ${limits.ASSISTANT_PER_MINUTE}\\)`));
  assert.match(assistant, new RegExp(`"UNCOIL_ASSISTANT_ACTIONS_PER_DAY", ${limits.ASK_AI_PER_DAY}\\)`));
  assert.match(readFileSync(new URL("./api-key-auth.ts", import.meta.url), "utf8"), new RegExp(`V1_RATE_LIMIT_PER_MINUTE = ${limits.V1_API_PER_MINUTE};`));
  const meaning = await import("./meaning-search.ts");
  assert.equal(meaning.meaningSearchesPerDay("free"), limits.MEANING_SEARCHES_PER_DAY.free);
  assert.equal(meaning.meaningSearchesPerDay("pro"), limits.MEANING_SEARCHES_PER_DAY.paid);
  assert.equal(FREE_MAX_SPAN_BYTES, limits.FREE_TRIM_KB * 1024);
});

test("seat counter and plan change rows read from the plan table", () => {
  assert.equal(seatCounterLabel(3, 2), "2 of 3 seats used");
  assert.equal(seatCounterLabel(null, 5), "5 seats used");
  assert.deepEqual(planChangeRows("free", "pro"), [
    { label: "Steps a month", from: "50k", to: "200k" },
    { label: "History", from: "30 days", to: "90 days" },
    { label: "People", from: "2", to: "3" },
  ]);
  assert.deepEqual(planChangeRows("pro", "team").map((row) => row.label), ["Steps a month", "People"]);
});

test("the daily cap is mentioned only from 80% of it, and says when it resets", () => {
  const now = new Date("2026-12-22T10:00:00Z");
  const day = (used: number, refused = false) => ({ used, limit: FREE_DAILY_SPAN_LIMIT, refused });
  assert.equal(dayUsageSentence(null, now), null);
  assert.equal(dayUsageSentence(day(7_999), now), null);
  assert.equal(dayUsageLevel(day(8_000)), "warn");
  assert.match(dayUsageSentence(day(8_000), now, "UTC")!, /^You've used 8,000 of the 10,000 spans .* until midnight UTC or an upgrade\.$/);
  assert.equal(dayUsageLevel(day(10_000)), "blocked");
  assert.match(dayUsageSentence(day(10_000), now, "Europe/Oslo")!, /New data is paused until midnight UTC \(1:00 AM your time\) or an upgrade\.$/);
  // An export too big for what was left was turned away, though the count is still under the cap.
  assert.equal(dayUsageLevel(day(9_600, true)), "blocked");
  assert.match(dayUsageSentence(day(9_600, true), now, "UTC")!, /9,600 of the 10,000 .* did not fit was not saved/);
});

test("the notice names the daily cap only when it is more urgent than the monthly limit", () => {
  const near = { used: 8_500, limit: FREE_DAILY_SPAN_LIMIT, refused: false };
  const full = { ...near, used: FREE_DAILY_SPAN_LIMIT };
  assert.equal(dayLimitComesFirst("ok", near), true);
  assert.equal(dayLimitComesFirst("warn", full), true);
  assert.equal(dayLimitComesFirst("warn", near), false);
  assert.equal(dayLimitComesFirst("blocked", full), false);
  assert.equal(dayLimitComesFirst("ok", null), false);
});

test("a limit message ending in the upgrade address reads as a full sentence without it", () => {
  const { text, upgrade } = splitUpgradeUrl(AI_CHECK_LIMIT_MESSAGE);
  assert.equal(upgrade, true);
  assert.match(text, /or upgrade\.$/);
  assert.ok(!text.includes("http"));
  assert.deepEqual(splitUpgradeUrl("Too many messages. Wait a moment."), { text: "Too many messages. Wait a moment.", upgrade: false });
});
