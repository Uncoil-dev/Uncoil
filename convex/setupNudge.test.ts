import { convexTest } from "convex-test";
import { expect, test, vi } from "vitest";
import { internal } from "./_generated/api";
import schema from "./schema";
import { createUnsubscribeToken, verifyUnsubscribeToken } from "./emailUnsubscribe";
import { groupByOwner, selectNudgeDue, setupNudgeEmail } from "./setupNudge";
const modules = import.meta.glob("./**/*.ts");

const HOUR = 60 * 60_000;
const now = Date.UTC(2026, 11, 7, 12);
const aged = (hours: number) => ({ createdAt: now - hours * HOUR });

test("selects only projects 24 to 72 hours old, boundaries included", () => {
  const projects = [
    { id: "young", ...aged(23.99) },
    { id: "min", ...aged(24) },
    { id: "mid", ...aged(48) },
    { id: "max", ...aged(72) },
    { id: "old", ...aged(72.01) },
  ];
  expect(selectNudgeDue(projects, now).map((p) => p.id)).toEqual(["min", "mid", "max"]);
});

test("skips projects with a run, a previous nudge, or an unsubscribed owner", () => {
  const projects = [
    { id: "ran", ...aged(30), firstRunAt: now - 2 * HOUR },
    { id: "nudged", ...aged(30), nudgedAt: now - HOUR },
    { id: "unsub", ...aged(30), ownerEmailOptIn: false },
    { id: "optedIn", ...aged(30), ownerEmailOptIn: true },
    { id: "unknown", ...aged(30) },
  ];
  expect(selectNudgeDue(projects, now).map((p) => p.id)).toEqual(["optedIn", "unknown"]);
});

test("the email asks for a real agent run, says a setup check does not count, and has no tracking", () => {
  const email = setupNudgeEmail([{ name: "Demo <agent>", projectId: "abc123" }]);
  for (const body of [email.text, email.html]) {
    expect(body.replaceAll("&quot;", '"')).toContain('npx "@uncoil.dev/sdk" doctor');
    expect(body).toContain("uncoil doctor");
    expect(body).toContain("Run your agent once");
    expect(body).toContain("does not count");
  }
  expect(email.text).toContain("/docs/troubleshooting");
  expect(email.html).toContain("Demo &lt;agent&gt;");
  // Pictures come from our own fixed addresses, which say nothing about who opened the email.
  for (const [, src] of email.html.matchAll(/<img src="([^"]+)"/g)) expect(src).toMatch(/^https:\/\/www\.uncoil\.dev\/images\/email\/[\w-]+\.png$/);
});

test("an owner with several quiet projects gets one email that lists them all", () => {
  const groups = groupByOwner([
    { projectId: "p1", name: "my-first-project", ownerId: "kris" },
    { projectId: "p2", name: "my-first-agent", ownerId: "kris" },
    { projectId: "p3", name: "other", ownerId: "eve" },
  ]);
  expect(groups.map((group) => [group.ownerId, group.projects.map((p) => p.name)])).toEqual([
    ["kris", ["my-first-project", "my-first-agent"]],
    ["eve", ["other"]],
  ]);
  const email = setupNudgeEmail(groups[0].projects);
  expect(email.subject).toBe("Send your first trace to Uncoil");
  expect(email.text).toContain("my-first-project");
  expect(email.text).toContain("my-first-agent");
  expect(email.text).toContain("/dashboard/p2");
});

test("due picks only quiet, unnudged projects in the window, and a claim works once", async () => {
  const now = Date.now();
  const t = convexTest(schema, modules);
  const day = 24 * HOUR;
  const mk = (name: string, ageHours: number, extra: Record<string, unknown> = {}) =>
    t.run((ctx) => ctx.db.insert("projects", { name, ownerId: `o-${name}`, createdAt: now - ageHours * HOUR, ...extra }));
  const quiet = await mk("quiet", 30);
  await mk("young", 5);
  await mk("old", 4 * day / HOUR);
  await mk("nudged", 30, { nudgedAt: now - HOUR });
  const busy = await mk("busy", 30);
  await t.run((ctx) => ctx.db.insert("agentRuns", { runId: "r1", status: "completed", spanCount: 1, totalCostUsd: 0, startedAt: new Date().toISOString(), createdAt: new Date().toISOString(), projectId: busy }));
  const due = await t.query(internal.setupNudge.due, { now });
  expect(due.map((item) => item.name)).toEqual(["quiet"]);
  expect(await t.mutation(internal.setupNudge.claim, { projectId: quiet, now })).toBe(true);
  expect(await t.mutation(internal.setupNudge.claim, { projectId: quiet, now })).toBe(false);
  expect(await t.query(internal.setupNudge.due, { now })).toEqual([]);
});

test("setup checks and test traces do not cancel the reminder, a run from the agent does", async () => {
  const now = Date.now();
  const t = convexTest(schema, modules);
  const mk = async (name: string, runIds: string[]) => {
    const projectId = await t.run((ctx) => ctx.db.insert("projects", { name, ownerId: `o-${name}`, createdAt: now - 30 * HOUR }));
    for (const [index, runId] of runIds.entries()) {
      const at = new Date(now - (20 - index) * HOUR).toISOString();
      await t.run((ctx) => ctx.db.insert("agentRuns", { runId, status: "completed", spanCount: 1, totalCostUsd: 0, startedAt: at, createdAt: at, projectId }));
    }
  };
  await mk("checked", ["doctor_1", "doctor_2"]);
  await mk("tested", ["test_trace_1"]);
  await mk("onboarded", ["onboarding-1"]);
  await mk("uploaded", ["kept_1"]);
  await mk("busy", Array.from({ length: 20 }, (_, index) => `doctor_${index}`));
  await mk("real", ["doctor_3", "test_trace_2", "run_1"]);
  expect((await t.query(internal.setupNudge.due, { now })).map((item) => item.name).sort()).toEqual(["checked", "onboarded", "tested", "uploaded"]);
});

test("an owner who unsubscribed through a signed link is never selected", async () => {
  vi.stubEnv("UNCOIL_API_KEY_HASH_SECRET", "test-secret-not-real");
  const now = Date.now();
  const t = convexTest(schema, modules);
  const mk = (name: string) => t.run((ctx) => ctx.db.insert("projects", { name, ownerId: `o-${name}`, createdAt: now - 30 * HOUR }));
  await mk("stays");
  await mk("leaves");
  const token = await createUnsubscribeToken("setup", "o-leaves");
  const parsed = await verifyUnsubscribeToken(token);
  expect(parsed).toEqual({ scope: "setup", id: "o-leaves" });
  await t.mutation(internal.setupNudge.optOut, { ownerId: parsed!.id });
  await t.mutation(internal.setupNudge.optOut, { ownerId: parsed!.id });
  expect((await t.query(internal.setupNudge.due, { now })).map((item) => item.name)).toEqual(["stays"]);
  expect(setupNudgeEmail([{ name: "x", projectId: "p" }], "https://api.example.com/email/unsubscribe?t=abc").text).toContain("email/unsubscribe?t=abc");
  vi.unstubAllEnvs();
});
