import { describe, expect, it, vi } from "vitest";
import { cancelProjectSubscription } from "./cancel-project-subscription";

describe("cancelProjectSubscription", () => {
  it("turns off renewal at period end for the project's subscription", async () => {
    const update = vi.fn().mockResolvedValue({});
    const done = await cancelProjectSubscription({ subscriptions: { update } }, "sub_fake123", "proj1");
    expect(done).toBe(true);
    expect(update).toHaveBeenCalledWith("sub_fake123", { cancel_at_period_end: true });
  });

  it("does nothing for a free project or when billing is not configured", async () => {
    const update = vi.fn();
    expect(await cancelProjectSubscription({ subscriptions: { update } }, null, "proj1")).toBe(false);
    expect(await cancelProjectSubscription(null, "sub_fake123", "proj1")).toBe(false);
    expect(update).not.toHaveBeenCalled();
  });

  it("logs a structured error and does not throw when Stripe fails", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const update = vi.fn().mockRejectedValue(new Error("boom"));
    await expect(cancelProjectSubscription({ subscriptions: { update } }, "sub_fake123", "proj1")).resolves.toBe(false);
    expect(JSON.parse(spy.mock.calls[0][0] as string)).toMatchObject({ event: "project_delete.subscription_cancel_failed", projectId: "proj1" });
    spy.mockRestore();
  });
});
