import { expect, test } from "vitest";
import { heldHistory, historyPlanTier, withHeldHistory } from "./held-history";

const day = (n: number) => Date.UTC(2027, 0, n);

test("a drop from Enterprise holds everything, also through a second drop from a smaller plan", () => {
  const enterprise = { planTier: "enterprise" as const };
  const team = { ...enterprise, ...withHeldHistory(enterprise, { planTier: "team" as const }, day(1)) };
  expect(team.heldHistory).toEqual({ planTier: "enterprise", until: day(31) });
  const free = { ...team, ...withHeldHistory(team, { planTier: "free" as const }, day(5)) };
  expect(free.heldHistory).toEqual({ planTier: "enterprise", until: day(35) });
  expect(historyPlanTier(free, day(35) - 1)).toBe("enterprise");
  expect(historyPlanTier(free, day(35))).toBe("free");
});

test("two Enterprise plans that both ran out keep the later date", () => {
  const late = (n: number) => ({ planTier: "enterprise" as const, pastDueSince: day(n) });
  const project = { ...late(1), clerkOrgId: "org", workspacePlan: { ...late(4), ownerId: "boss", organizationId: "org" } };
  expect(heldHistory(project, day(12))).toEqual({ planTier: "enterprise", until: day(41) });
});

test("a move between plans that keep the same history, and a Free project, hold nothing", () => {
  expect(withHeldHistory({ planTier: "team" }, { planTier: "pro" as const }, day(1)).heldHistory).toBeUndefined();
  expect(withHeldHistory({ planTier: "pro" }, { planTier: "team" as const }, day(1)).heldHistory).toBeUndefined();
  expect(heldHistory({}, day(1))).toBeNull();
});
