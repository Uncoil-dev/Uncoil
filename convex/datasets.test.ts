/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");

async function setup() {
  const t = convexTest(schema, modules);
  const projectId = await t.run((ctx) => ctx.db.insert("projects", { name: "Test", clerkOrgId: "org", clerkUserId: "owner", apiKeyHash: "hash", apiKeyStatus: "active" }));
  return { t, projectId, owner: t.withIdentity({ subject: "owner", orgId: "org" }), outsider: t.withIdentity({ subject: "outsider", orgId: "other" }) };
}

test("overview counts rows and hides restricted datasets from others", async () => {
  const { t, owner, projectId } = await setup();
  const open = await owner.mutation(api.evaluation.createDataset, { projectId, name: "open" });
  await owner.mutation(api.evaluation.createDataset, { projectId, name: "secret", access: "restricted" });
  await owner.mutation(api.evaluation.addDatasetItem, { projectId, datasetId: open, input: "a", expectedOutput: "b" });
  await owner.mutation(api.evaluation.addDatasetItem, { projectId, datasetId: open, input: "c" });
  const member = t.withIdentity({ subject: "member", orgId: "org" });
  const seen = await member.query(api.datasets.overview, { projectId });
  expect(seen.map((row) => row.dataset.name)).toEqual(["open"]);
  expect(seen[0]).toMatchObject({ itemCount: 2, withExpected: 1, fromTraces: 0, experimentCount: 0 });
  expect((await owner.query(api.datasets.overview, { projectId })).map((row) => row.dataset.name).sort()).toEqual(["open", "secret"]);
});

test("items are oldest first and other projects see nothing", async () => {
  const { owner, outsider, projectId } = await setup();
  const id = await owner.mutation(api.evaluation.createDataset, { projectId, name: "d" });
  for (const input of ["one", "two", "three"]) await owner.mutation(api.evaluation.addDatasetItem, { projectId, datasetId: id, input });
  expect((await owner.query(api.datasets.items, { projectId, datasetId: id }))?.rows.map((row) => row.input)).toEqual(["one", "two", "three"]);
  expect(await outsider.query(api.datasets.items, { projectId, datasetId: id })).toBeNull();
});

test("editing and deleting a row bumps the dataset version and validates", async () => {
  const { t, owner, outsider, projectId } = await setup();
  const id = await owner.mutation(api.evaluation.createDataset, { projectId, name: "d" });
  const itemId = await owner.mutation(api.evaluation.addDatasetItem, { projectId, datasetId: id, input: "old" });
  const before = (await t.run((ctx) => ctx.db.get(id)))!.version!;
  await owner.mutation(api.datasets.updateItem, { projectId, itemId, input: " new ", expectedOutput: "  " });
  const edited = await t.run((ctx) => ctx.db.get(itemId));
  expect(edited?.input).toBe("new");
  expect(edited?.expectedOutput).toBeUndefined();
  expect((await t.run((ctx) => ctx.db.get(id)))!.version).toBe(before + 1);
  await owner.mutation(api.datasets.updateItem, { projectId, itemId, input: "new" });
  expect((await t.run((ctx) => ctx.db.get(id)))!.version).toBe(before + 1);
  await expect(owner.mutation(api.datasets.updateItem, { projectId, itemId, input: "  " })).rejects.toThrow("needs an input");
  await expect(outsider.mutation(api.datasets.updateItem, { projectId, itemId, input: "x" })).rejects.toThrow();
  await owner.mutation(api.datasets.deleteItem, { projectId, itemId });
  expect(await t.run((ctx) => ctx.db.get(itemId))).toBeNull();
  expect((await t.run((ctx) => ctx.db.get(id)))!.version).toBe(before + 2);
});

test("annotators and viewers cannot edit or delete dataset rows", async () => {
  const { t, owner, projectId } = await setup();
  const datasetId = await owner.mutation(api.evaluation.createDataset, { projectId, name: "d" });
  await owner.mutation(api.evaluation.addDatasetItem, { projectId, datasetId, input: "a" });
  const [item] = await t.run((ctx) => ctx.db.query("datasetItems").collect());
  for (const orgRole of ["annotator", "org:viewer"]) {
    const reader = t.withIdentity({ subject: orgRole, orgId: "org", orgRole });
    await expect(reader.mutation(api.datasets.updateItem, { projectId, itemId: item._id, input: "x" })).rejects.toThrow("Developer access required");
    await expect(reader.mutation(api.datasets.deleteItem, { projectId, itemId: item._id })).rejects.toThrow("Developer access required");
  }
  expect((await t.run((ctx) => ctx.db.get(item._id)))?.input).toBe("a");
  await t.withIdentity({ subject: "dev", orgId: "org", orgRole: "member" }).mutation(api.datasets.updateItem, { projectId, itemId: item._id, input: "x" });
  expect((await t.run((ctx) => ctx.db.get(item._id)))?.input).toBe("x");
});

test("a set cannot be renamed to the name of another one", async () => {
  const { owner, projectId } = await setup();
  await owner.mutation(api.evaluation.createDataset, { projectId, name: "a" });
  const datasetId = await owner.mutation(api.evaluation.createDataset, { projectId, name: "b" });
  await expect(owner.mutation(api.evaluation.updateDataset, { projectId, datasetId, name: " a " })).rejects.toThrow("already exists");
  await owner.mutation(api.evaluation.updateDataset, { projectId, datasetId, name: "b" });
});

test("an API key reads the open sets of its own project page by page, never a restricted one", async () => {
  const { t, owner, projectId } = await setup();
  const open = await owner.mutation(api.evaluation.createDataset, { projectId, name: "refunds" });
  await owner.mutation(api.evaluation.createDataset, { projectId, name: "secret", access: "restricted" });
  await owner.mutation(api.evaluation.promoteTraceToDataset, { projectId, datasetId: open, traceId: "run_1", input: "row 0" });
  for (let i = 1; i < 60; i++) await owner.mutation(api.evaluation.addDatasetItem, { projectId, datasetId: open, input: `row ${i}`, expectedOutput: "ok" });
  const read = (apiKeyHash: string, name: string, cursor: string | null = null) => t.query(api.datasets.readWithKey, { apiKeyHash, name, cursor });
  const first = await read("hash", "refunds");
  expect(first?.rows[0]).toEqual({ id: expect.any(String), input: "row 0", expectedOutput: undefined, traceId: "run_1" });
  const second = await read("hash", "refunds", first!.nextCursor);
  expect([...first!.rows, ...second!.rows].map((row) => row.input)).toEqual(Array.from({ length: 60 }, (_, i) => `row ${i}`));
  expect(second!.nextCursor).toBeNull();
  expect(await read("hash", "secret")).toBeNull();
  await t.run((ctx) => ctx.db.insert("projects", { name: "Other", clerkOrgId: "org2", clerkUserId: "x", apiKeyHash: "other", apiKeyStatus: "active" }));
  expect(await read("other", "refunds")).toBeNull();
  await t.run((ctx) => ctx.db.patch(projectId, { apiKeyStatus: "paused" }));
  expect(await read("hash", "refunds")).toBeNull();
});
