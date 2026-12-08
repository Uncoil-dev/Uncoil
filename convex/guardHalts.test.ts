import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
const modules = import.meta.glob("./**/*.ts");

async function setup() {
  const t = convexTest(schema, modules);
  await t.run((ctx) => ctx.db.insert("projects", { name: "Mine", clerkOrgId: "org", clerkUserId: "owner", apiKeyHash: "mine", apiKeyStatus: "active", planTier: "pro" }));
  await t.run((ctx) => ctx.db.insert("projects", { name: "Other", clerkOrgId: "org2", clerkUserId: "other", apiKeyHash: "other", apiKeyStatus: "active" }));
  return t;
}

test("a halt applies by run, then agent, then project, and clearing it lets runs go on", async () => {
  const t = await setup();
  const check = (runId?: string, agent?: string) => t.query(api.guardHalts.check, { apiKeyHash: "mine", runId, agent });
  expect(await check("r1", "planner")).toEqual({ halt: null, maxCostUsd: null });

  await t.mutation(api.guardHalts.set, { apiKeyHash: "mine", scope: "agent", target: "planner", reason: "runaway" });
  expect((await check("r1", "planner"))?.halt).toMatchObject({ scope: "agent", target: "planner", reason: "runaway" });
  expect((await check("r1", "writer"))?.halt).toBeNull();

  await t.mutation(api.guardHalts.set, { apiKeyHash: "mine", scope: "run", target: "r1", reason: "this one" });
  expect((await check("r1", "planner"))?.halt).toMatchObject({ scope: "run", reason: "this one" });

  await t.mutation(api.guardHalts.set, { apiKeyHash: "mine", scope: "project" });
  expect((await check("r2", "writer"))?.halt).toMatchObject({ scope: "project", target: "", reason: "Stopped by kill switch." });

  await t.mutation(api.guardHalts.clear, { apiKeyHash: "mine", scope: "project" });
  await t.mutation(api.guardHalts.clear, { apiKeyHash: "mine", scope: "agent", target: "planner" });
  expect((await check("r2", "planner"))?.halt).toBeNull();
});

test("setting the same halt twice keeps one flag, and another project's key cannot see or clear it", async () => {
  const t = await setup();
  await t.mutation(api.guardHalts.set, { apiKeyHash: "mine", scope: "project", reason: "first" });
  await t.mutation(api.guardHalts.set, { apiKeyHash: "mine", scope: "project", reason: "second" });
  expect(await t.run((ctx) => ctx.db.query("guardHalts").collect())).toHaveLength(1);

  expect((await t.query(api.guardHalts.check, { apiKeyHash: "other", runId: "r1" }))?.halt).toBeNull();
  expect(await t.mutation(api.guardHalts.clear, { apiKeyHash: "other", scope: "project" })).toEqual({ cleared: 0 });
  expect((await t.query(api.guardHalts.check, { apiKeyHash: "mine" }))?.halt).toMatchObject({ reason: "second" });
  expect(await t.query(api.guardHalts.check, { apiKeyHash: "unknown" })).toBeNull();
  await expect(t.mutation(api.guardHalts.set, { apiKeyHash: "mine", scope: "agent" })).rejects.toThrow("needs a target");
});

test("a Free project cannot turn the kill switch on", async () => {
  const t = await setup();
  await t.run((ctx) => ctx.db.insert("projects", { name: "Free", clerkOrgId: "org3", clerkUserId: "free", apiKeyHash: "free", apiKeyStatus: "active" }));
  expect(await t.mutation(api.guardHalts.set, { apiKeyHash: "free", scope: "project" })).toEqual({ upgradeRequired: true });
  expect(await t.run((ctx) => ctx.db.query("guardHalts").collect())).toHaveLength(0);
});

test("a paid project's cost cap is returned by the check, and removing it leaves none", async () => {
  const t = await setup();
  expect((await t.query(api.guardHalts.check, { apiKeyHash: "mine" }))?.maxCostUsd).toBeNull();
  expect(await t.mutation(api.guardHalts.setCap, { apiKeyHash: "mine", maxCostUsd: 2.5 })).toEqual({ maxCostUsd: 2.5 });
  expect(await t.query(api.guardHalts.check, { apiKeyHash: "mine", agent: "planner" })).toEqual({ halt: null, maxCostUsd: 2.5 });
  expect((await t.query(api.guardHalts.check, { apiKeyHash: "other" }))?.maxCostUsd).toBeNull();
  await expect(t.mutation(api.guardHalts.setCap, { apiKeyHash: "mine", maxCostUsd: -1 })).rejects.toThrow("above 0");
  await t.mutation(api.guardHalts.setCap, { apiKeyHash: "mine", maxCostUsd: null });
  expect((await t.query(api.guardHalts.check, { apiKeyHash: "mine" }))?.maxCostUsd).toBeNull();
});

test("a Free project cannot set a cost cap but can always remove one", async () => {
  const t = await setup();
  expect(await t.mutation(api.guardHalts.setCap, { apiKeyHash: "other", maxCostUsd: 1 })).toEqual({ upgradeRequired: true });
  expect(await t.mutation(api.guardHalts.setCap, { apiKeyHash: "other", maxCostUsd: null })).toEqual({ maxCostUsd: null });
});
