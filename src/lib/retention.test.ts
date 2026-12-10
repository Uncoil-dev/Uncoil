import assert from "node:assert/strict";
import test from "node:test";

import { plans } from "./pricing-plans.ts";
import { effectiveExperimentRetentionDays, effectiveRetentionDays, groupProjectsByRetention, isWithinRetention, keepLabel, keptRunLimit, keptRunsLine, planRetentionDays } from "./retention.ts";

test("retention days match the pricing page", () => {
  for (const plan of plans) {
    assert.equal(`${planRetentionDays(plan.id)} days`, plan.retention);
  }
});

test("a missing tier counts as free, enterprise and unknown tiers have no plan limit", () => {
  assert.equal(planRetentionDays(undefined), 30);
  assert.equal(planRetentionDays("enterprise"), null);
  assert.equal(planRetentionDays("something-new"), null);
});

test("a project keeps the shorter of its plan and its own setting", () => {
  assert.equal(effectiveRetentionDays("free", 365), 30);
  assert.equal(effectiveRetentionDays("pro", undefined), 90);
  assert.equal(effectiveRetentionDays("team", 14), 14);
  assert.equal(effectiveRetentionDays("enterprise", undefined), null);
  assert.equal(effectiveRetentionDays("enterprise", 400), 400);
  assert.equal(effectiveRetentionDays("pro", 0), 90);
});

test("projects are grouped by days and unlimited ones are left out", () => {
  const groups = groupProjectsByRetention([
    { projectId: "a", planTier: "free" },
    { projectId: "b", planTier: "free", retentionDays: 365 },
    { projectId: "c", planTier: "pro" },
    { projectId: "d", planTier: "enterprise" },
  ]);
  assert.deepEqual([...groups.entries()], [[30, ["a", "b"]], [90, ["c"]]]);
});

test("a run exactly at the window edge is shown and one just past it is not", () => {
  const now = Date.parse("2026-11-30T12:00:00.000Z");
  const edge = new Date(now - 7 * 24 * 60 * 60 * 1000).toISOString();
  assert.equal(isWithinRetention({ startedAt: edge }, 7, now), true);
  assert.equal(isWithinRetention({ startedAt: new Date(Date.parse(edge) - 1).toISOString() }, 7, now), false);
});

test("retention compares instants, prefers createdAt and never hides runs when there is no limit", () => {
  const now = Date.parse("2026-11-30T12:00:00.000Z");
  // Same instant as the 7-day edge, written with a +02:00 offset.
  assert.equal(isWithinRetention({ startedAt: "2026-11-23T14:00:00+02:00" }, 7, now), true);
  assert.equal(isWithinRetention({ startedAt: "2026-11-30T00:00:00Z", createdAt: "2026-11-01T00:00:00Z" }, 7, now), false);
  assert.equal(isWithinRetention({ startedAt: "2020-01-01T00:00:00Z" }, null, now), true);
});

test("a kept run stays visible past the window until its keep date passes", () => {
  const now = Date.parse("2026-11-30T12:00:00.000Z");
  const old = { startedAt: "2026-10-01T00:00:00Z" };
  assert.equal(isWithinRetention({ ...old, keepUntil: now + 1 }, 7, now), true);
  assert.equal(isWithinRetention({ ...old, keepUntil: now }, 7, now), false);
  assert.equal(keptRunLimit(undefined), 200);
  assert.equal(keptRunLimit("enterprise"), 10_000);
});

test("the keep button and plan lines say what is kept and until when", () => {
  const now = Date.parse("2026-12-09T12:00:00.000Z");
  assert.equal(keepLabel(null, now), "Keep run");
  assert.equal(keepLabel({ keepUntil: now - 1 }, now), "Keep run");
  assert.equal(keepLabel({ keepUntil: Date.parse("2027-03-09T12:00:00Z") }, now), "Kept to Mar 9");
  assert.equal(keptRunsLine("pro"), "Keep up to 2,000 runs for 90 days");
  assert.equal(keptRunsLine("enterprise"), "Keep up to 10,000 runs for 90 days");
});

test("experiments are kept until a project picks a window, which never passes the plan", () => {
  assert.equal(effectiveExperimentRetentionDays("free", undefined), null);
  assert.equal(effectiveExperimentRetentionDays("free", 7), 7);
  assert.equal(effectiveExperimentRetentionDays("free", 365), 30);
  assert.equal(effectiveExperimentRetentionDays("enterprise", 400), 400);
  assert.equal(effectiveExperimentRetentionDays("pro", 0), null);
});
