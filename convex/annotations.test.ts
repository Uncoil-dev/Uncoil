/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");

async function setup() {
  const t = convexTest(schema, modules);
  const projectId = await t.run((ctx) => ctx.db.insert("projects", { name: "Test", clerkOrgId: "org", clerkUserId: "owner", apiKeyHash: "hash", apiKeyStatus: "active" }));
  return { t, projectId, owner: t.withIdentity({ subject: "owner", orgId: "org" }), other: t.withIdentity({ subject: "other", orgId: "org" }) };
}

test("a submitted review stores its label on the item so agreement can be computed", async () => {
  const { t, owner, projectId } = await setup();
  const a = await owner.mutation(api.annotations.create, { projectId, traceId: "t1" });
  const b = await owner.mutation(api.annotations.create, { projectId, traceId: "t1" });
  for (const id of [a, b]) {
    await owner.mutation(api.annotations.claim, { projectId, annotationId: id });
    await owner.mutation(api.annotations.submitReview, { projectId, annotationId: id, label: "good", score: 0.9, notes: " fine " });
  }
  const done = await t.run((ctx) => ctx.db.get(a));
  expect(done).toMatchObject({ status: "completed", label: "good", notes: "fine", confidence: 0.9 });
  expect((await owner.query(api.annotations.agreement, { projectId }))?.agreement).toBe(1);
});

test("releasing puts an item back in line and only its reviewer may do it", async () => {
  const { t, owner, other, projectId } = await setup();
  const id = await owner.mutation(api.annotations.create, { projectId, traceId: "t1" });
  await expect(owner.mutation(api.annotations.release, { projectId, annotationId: id })).rejects.toThrow("in review");
  await owner.mutation(api.annotations.claim, { projectId, annotationId: id });
  await expect(other.mutation(api.annotations.release, { projectId, annotationId: id })).rejects.toThrow("someone else");
  await owner.mutation(api.annotations.release, { projectId, annotationId: id });
  const doc = await t.run((ctx) => ctx.db.get(id));
  expect(doc?.status).toBe("queued");
  expect(doc?.assignee).toBeUndefined();
});

test("annotators label and review, viewers cannot, and only developers hand out work", async () => {
  const { t, owner, projectId } = await setup();
  const annotator = t.withIdentity({ subject: "ann", orgId: "org", orgRole: "annotator" });
  const viewer = t.withIdentity({ subject: "view", orgId: "org", orgRole: "org:viewer" });
  const id = await annotator.mutation(api.annotations.create, { projectId, traceId: "t1" });
  await annotator.mutation(api.annotations.claim, { projectId, annotationId: id });
  await annotator.mutation(api.annotations.release, { projectId, annotationId: id });
  await annotator.mutation(api.annotations.submitReview, { projectId, annotationId: id, label: "bad" });
  expect(await t.run((ctx) => ctx.db.get(id))).toMatchObject({ status: "completed", label: "bad" });

  await expect(annotator.mutation(api.annotations.assign, { projectId, annotationId: id, assignee: "x", method: "manual" })).rejects.toThrow("Developer access required");
  await expect(annotator.mutation(api.annotations.assignNext, { projectId, reviewerIds: ["x"], strategy: "round_robin" })).rejects.toThrow("Developer access required");
  for (const call of [
    viewer.mutation(api.annotations.create, { projectId, traceId: "t2" }),
    viewer.mutation(api.annotations.update, { projectId, annotationId: id, status: "queued" }),
    viewer.mutation(api.annotations.claim, { projectId, annotationId: id }),
    viewer.mutation(api.annotations.submitReview, { projectId, annotationId: id, label: "good" }),
  ]) await expect(call).rejects.toThrow("Annotator access required");
  expect(await t.run((ctx) => ctx.db.get(id))).toMatchObject({ label: "bad" });
  await owner.mutation(api.annotations.assign, { projectId, annotationId: id, assignee: "ann", method: "manual" });
});

test("an annotator takes the next item only for themselves", async () => {
  const { t, owner, other, projectId } = await setup();
  const annotator = t.withIdentity({ subject: "ann", orgId: "org", orgRole: "annotator" });
  const viewer = t.withIdentity({ subject: "view", orgId: "org", orgRole: "viewer" });
  const outsider = t.withIdentity({ subject: "out", orgId: "elsewhere", orgRole: "annotator" });
  const first = await owner.mutation(api.annotations.create, { projectId, traceId: "t1" });
  const second = await owner.mutation(api.annotations.create, { projectId, traceId: "t2" });
  const next = (reviewerIds: string[]) => ({ projectId, reviewerIds, strategy: "least_loaded" as const });

  for (const reviewerIds of [["other"], ["ann", "other"], ["other", " ann "]]) {
    await expect(annotator.mutation(api.annotations.assignNext, next(reviewerIds))).rejects.toThrow("Developer access required");
  }
  await expect(annotator.mutation(api.annotations.assignNext, next([]))).rejects.toThrow("At least one reviewer");
  await expect(viewer.mutation(api.annotations.assignNext, next(["view"]))).rejects.toThrow("Annotator access required");
  await expect(outsider.mutation(api.annotations.assignNext, next(["out"]))).rejects.toThrow("access denied");
  expect(await t.run((ctx) => ctx.db.get(first))).toMatchObject({ status: "queued" });

  expect(await annotator.mutation(api.annotations.assignNext, next(["ann"]))).toEqual({ annotationId: first, assignee: "ann" });
  expect(await t.run((ctx) => ctx.db.get(first))).toMatchObject({ status: "in_review", assignee: "ann" });
  expect(await other.mutation(api.annotations.assignNext, next(["ann"]))).toEqual({ annotationId: second, assignee: "ann" });
  expect(await annotator.mutation(api.annotations.assignNext, next(["ann"]))).toBeNull();
});

test("giving an item back puts it behind everything waiting, and the only item comes round again", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: 1_000 });
  try {
    const { t, owner, projectId } = await setup();
    const add = async (traceId: string) => { vi.advanceTimersByTime(10); return owner.mutation(api.annotations.create, { projectId, traceId }); };
    const next = async () => (await owner.mutation(api.annotations.assignNext, { projectId, reviewerIds: ["owner"], strategy: "least_loaded" }))?.annotationId;
    const giveBack = async (annotationId: Id<"annotations">) => { vi.advanceTimersByTime(10); await owner.mutation(api.annotations.release, { projectId, annotationId }); };
    // An item saved before queue times existed still goes first.
    const old = await t.run((ctx) => ctx.db.insert("annotations", { projectId, traceId: "old", status: "queued", createdBy: "owner", createdAt: 1 }));
    const second = await add("second");
    expect(await next()).toBe(old);
    await giveBack(old);
    const late = await add("late");
    expect(await next()).toBe(second);
    expect(await next()).toBe(old);
    expect(await next()).toBe(late);
    expect(await next()).toBeUndefined();
    await giveBack(late);
    expect(await next()).toBe(late);
  } finally { vi.useRealTimers(); }
});

test("an annotator cannot change an item someone else holds, but a developer can", async () => {
  const { t, owner, other, projectId } = await setup();
  const annotator = t.withIdentity({ subject: "ann", orgId: "org", orgRole: "annotator" });
  const id = await owner.mutation(api.annotations.create, { projectId, traceId: "t1" });
  const row = () => t.run((ctx) => ctx.db.get(id));
  await owner.mutation(api.annotations.assign, { projectId, annotationId: id, assignee: "bob", method: "manual" });
  for (const status of ["queued", "in_review", "completed"] as const) {
    await expect(annotator.mutation(api.annotations.update, { projectId, annotationId: id, status, label: "bad" })).rejects.toThrow("someone else");
  }
  // A second opinion is kept, without finishing the item for the person who holds it.
  await annotator.mutation(api.annotations.submitReview, { projectId, annotationId: id, label: "bad" });
  expect(await row()).toMatchObject({ status: "in_review", assignee: "bob" });
  expect((await row())?.label).toBeUndefined();
  expect(await owner.query(api.annotations.listReviews, { projectId, annotationId: id })).toMatchObject([{ reviewerId: "ann", label: "bad", status: "submitted" }]);

  await other.mutation(api.annotations.update, { projectId, annotationId: id, status: "completed", label: "good" });
  await expect(annotator.mutation(api.annotations.update, { projectId, annotationId: id, status: "queued" })).rejects.toThrow("someone else");
  await other.mutation(api.annotations.update, { projectId, annotationId: id, status: "queued" });
  expect(await row()).toMatchObject({ status: "queued", label: "good" });

  await annotator.mutation(api.annotations.assignNext, { projectId, reviewerIds: ["ann"], strategy: "least_loaded" });
  await annotator.mutation(api.annotations.update, { projectId, annotationId: id, status: "completed", label: "bad" });
  expect(await row()).toMatchObject({ status: "completed", label: "bad", assignee: "ann" });
});
