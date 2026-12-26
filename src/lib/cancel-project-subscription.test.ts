import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cancelProjectSubscription } from "./cancel-project-subscription";

const active = { status: "active", cancel_at_period_end: false };
const client = (state: { status: string; cancel_at_period_end: boolean; cancel_at?: number | null }) => ({ retrieve: vi.fn(async () => state), update: vi.fn(async (): Promise<unknown> => ({})) });

describe("cancelProjectSubscription", () => {
  beforeEach(() => { vi.spyOn(console, "error").mockImplementation(() => {}); vi.spyOn(console, "warn").mockImplementation(() => {}); });
  afterEach(() => { vi.restoreAllMocks(); });

  it("turns off renewal at period end for the project's subscription", async () => {
    const subscriptions = client(active);
    expect(await cancelProjectSubscription({ subscriptions }, "sub_fake123", "proj1")).toBe(true);
    expect(subscriptions.update).toHaveBeenCalledWith("sub_fake123", { cancel_at_period_end: true }, expect.objectContaining({ timeout: 10_000 }));
  });

  it("leaves a subscription alone that has ended or is already set to end", async () => {
    for (const state of [{ status: "canceled", cancel_at_period_end: false }, { status: "active", cancel_at_period_end: true }, { ...active, cancel_at: 1 }]) {
      const subscriptions = client(state);
      expect(await cancelProjectSubscription({ subscriptions }, "sub_fake123", "proj1")).toBe(true);
      expect(subscriptions.update).not.toHaveBeenCalled();
    }
  });

  it("counts a subscription Stripe no longer has as stopped, but not one that lives in the other mode", async () => {
    const fails = (message: string) => ({ subscriptions: { ...client(active), retrieve: vi.fn().mockRejectedValue(Object.assign(new Error(message), { code: "resource_missing" })) } });
    expect(await cancelProjectSubscription(fails("No such subscription: 'sub_fake123'"), "sub_fake123", "proj1")).toBe(true);
    expect(await cancelProjectSubscription(fails("No such subscription: 'sub_fake123'; a similar object exists in live mode, but a test mode key was used to make this request."), "sub_fake123", "proj1")).toBe(false);
  });

  it("logs a structured error and reports false when Stripe fails or is not configured", async () => {
    const subscriptions = { ...client(active), update: vi.fn().mockRejectedValue(new Error("boom")) };
    expect(await cancelProjectSubscription({ subscriptions }, "sub_fake123", "proj1")).toBe(false);
    expect(await cancelProjectSubscription(null, "sub_fake123", "proj1")).toBe(false);
    expect(JSON.parse(vi.mocked(console.error).mock.calls[0][0] as string)).toMatchObject({ event: "project_delete.subscription_cancel_failed", projectId: "proj1" });
  });
});
