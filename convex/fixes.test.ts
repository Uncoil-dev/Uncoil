/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { MAX_PER_FINGERPRINT, MAX_PER_PROJECT } from "./fixes";
const modules = import.meta.glob("./**/*.ts");

async function setup() {
  const t = convexTest(schema, modules);
  await t.run((ctx) => ctx.db.insert("projects", { name: "Mine", clerkOrgId: "org", clerkUserId: "owner", apiKeyHash: "mine", apiKeyStatus: "active" }));
  await t.run((ctx) => ctx.db.insert("projects", { name: "Other", clerkOrgId: "org2", clerkUserId: "other", apiKeyHash: "other", apiKeyStatus: "active" }));
  await t.run((ctx) => ctx.db.insert("projects", { name: "Paused", clerkOrgId: "org3", clerkUserId: "p", apiKeyHash: "paused", apiKeyStatus: "paused" }));
  return t;
}

test("notes come back newest first for the same fingerprint only", async () => {
  const t = await setup();
  await t.mutation(api.fixes.add, { apiKeyHash: "mine", fingerprint: "abc123", note: "  raised the timeout  ", release: "v2" });
  await t.mutation(api.fixes.add, { apiKeyHash: "mine", fingerprint: "abc123", note: "retry on 429", runId: "r9" });
  await t.mutation(api.fixes.add, { apiKeyHash: "mine", fingerprint: "zzz", note: "unrelated" });
  const notes = await t.query(api.fixes.listByFingerprint, { apiKeyHash: "mine", fingerprint: "abc123" });
  expect(notes?.map((n) => n.note)).toEqual(["retry on 429", "raised the timeout"]);
  expect(notes?.[1]).toMatchObject({ release: "v2" });
});

test("another project's key never sees or shares notes, and a paused key is refused", async () => {
  const t = await setup();
  await t.mutation(api.fixes.add, { apiKeyHash: "mine", fingerprint: "abc123", note: "mine only" });
  expect(await t.query(api.fixes.listByFingerprint, { apiKeyHash: "other", fingerprint: "abc123" })).toEqual([]);
  expect(await t.query(api.fixes.listByFingerprint, { apiKeyHash: "paused", fingerprint: "abc123" })).toBeNull();
  expect(await t.mutation(api.fixes.add, { apiKeyHash: "paused", fingerprint: "abc123", note: "x" })).toBeNull();
  expect(await t.mutation(api.fixes.add, { apiKeyHash: "nope", fingerprint: "abc123", note: "x" })).toBeNull();
});

test("empty and oversized input is rejected", async () => {
  const t = await setup();
  await expect(t.mutation(api.fixes.add, { apiKeyHash: "mine", fingerprint: "abc", note: "   " })).rejects.toThrow("note is required");
  await expect(t.mutation(api.fixes.add, { apiKeyHash: "mine", fingerprint: "abc", note: "x".repeat(501) })).rejects.toThrow("too long");
});

test("a fingerprint keeps only its newest notes and a full project refuses more", async () => {
  const t = await setup();
  for (let i = 0; i < MAX_PER_FINGERPRINT + 3; i++) {
    await t.mutation(api.fixes.add, { apiKeyHash: "mine", fingerprint: "abc", note: `note ${i}` });
  }
  const rows = await t.run((ctx) => ctx.db.query("fixes").collect());
  expect(rows).toHaveLength(MAX_PER_FINGERPRINT);
  expect(rows.some((r) => r.note === "note 0")).toBe(false);
  expect(rows.some((r) => r.note === `note ${MAX_PER_FINGERPRINT + 2}`)).toBe(true);

  const project = await t.run((ctx) => ctx.db.query("projects").withIndex("by_apiKeyHash", (q) => q.eq("apiKeyHash", "mine")).unique());
  await t.run(async (ctx) => {
    for (let i = 0; i < MAX_PER_PROJECT - MAX_PER_FINGERPRINT; i++) {
      await ctx.db.insert("fixes", { projectId: project!._id, fingerprint: `fp${i}`, note: "n", createdAt: 1 });
    }
  });
  await expect(t.mutation(api.fixes.add, { apiKeyHash: "mine", fingerprint: "new", note: "x" })).rejects.toThrow("limit");
  // Another fingerprint's notes are untouched, and a full fingerprint can still rotate.
  await expect(t.mutation(api.fixes.add, { apiKeyHash: "mine", fingerprint: "abc", note: "rotate" })).resolves.toBeTruthy();
});
