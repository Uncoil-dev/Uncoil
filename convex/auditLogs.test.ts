import { convexTest } from "convex-test";
import { anyApi } from "convex/server";
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");

async function setup() {
  const t = convexTest(schema, modules);
  const projectId = await t.run((ctx) =>
    ctx.db.insert("projects", {
      name: "Test",
      clerkOrgId: "org",
      clerkUserId: "owner",
    }),
  );
  return {
    t,
    projectId,
    member: t.withIdentity({
      subject: "member",
      orgId: "org",
      email: "member@example.com",
    }),
    outsider: t.withIdentity({ subject: "outsider", orgId: "other" }),
  };
}

async function seed(
  t: Awaited<ReturnType<typeof setup>>["t"],
  projectId: Id<"projects">,
  count: number,
) {
  await t.run(async (ctx) => {
    for (let i = 1; i <= count; i++) {
      await ctx.db.insert("auditLogs", {
        projectId,
        actorId: "owner",
        action: "test.seed",
        resource: `item-${i}`,
        summary: `Entry ${i}`,
        createdAt: i,
      });
    }
  });
}

test("listByProject returns entries newest first", async () => {
  const { t, member, projectId } = await setup();
  await seed(t, projectId, 3);
  const rows = await member.query(api.auditLogs.listByProject, { projectId });
  expect(rows.map((r) => r.summary)).toEqual(["Entry 3", "Entry 2", "Entry 1"]);
});

test("limit is clamped between 1 and 250", async () => {
  const { t, member, projectId } = await setup();
  await seed(t, projectId, 260);
  const list = (limit?: number) =>
    member.query(api.auditLogs.listByProject, { projectId, limit });
  expect(await list(0)).toHaveLength(1);
  expect(await list(-5)).toHaveLength(1);
  expect(await list(10)).toHaveLength(10);
  expect(await list(1000)).toHaveLength(250);
  expect(await list()).toHaveLength(100);
  const [newest] = await list(0);
  expect(newest.summary).toBe("Entry 260");
});

test("people outside the project get an empty list", async () => {
  const { t, member, outsider, projectId } = await setup();
  await seed(t, projectId, 1);
  expect(await member.query(api.auditLogs.listByProject, { projectId })).toHaveLength(1);
  expect(await outsider.query(api.auditLogs.listByProject, { projectId })).toEqual([]);
  expect(await t.query(api.auditLogs.listByProject, { projectId })).toEqual([]);
});

test("nobody can write an entry of their own by calling the server directly", async () => {
  const { t, projectId } = await setup();
  for (const orgRole of ["owner", "admin", "member", "annotator", "viewer"]) {
    const person = t.withIdentity({ subject: orgRole, orgId: "org", orgRole });
    await expect(
      person.mutation(anyApi.auditLogs.record, { projectId, action: "rotated", resource: "api_key", summary: "Project API key rotated" }),
    ).rejects.toThrow();
  }
  expect(await t.run((ctx) => ctx.db.query("auditLogs").collect())).toEqual([]);
});
