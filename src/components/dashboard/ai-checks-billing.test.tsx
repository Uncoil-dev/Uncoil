import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AiChecksBillingView, aiCheckStatus, requestAiChecks, type AiCheckSummary } from "./ai-checks-billing";

const days = Array.from({ length: 30 }, (_, i) => ({ day: `2026-11-${String(i + 1).padStart(2, "0")}`, judge: i, tests: 1 }));
const pro = (usedThisMonth: number, topupChecksLeft: number): AiCheckSummary => ({ planTier: "pro", level: 5_000, monthlyLimit: 7_000, usedThisMonth, dailyLimit: null, usedToday: 0, topupChecksLeft, topups: [], days, alerts: true });

describe("aiCheckStatus", () => {
  it.each([
    [1_000, 0, "On track"],
    [6_000, 0, "Getting close"],
    [7_000, 500, "Using top-ups"],
    [7_000, 0, "Paused"],
  ])("%i used with %i top-up checks left reads %s", (used, topups, expected) => {
    expect(aiCheckStatus(pro(used, topups)).status).toBe(expected);
  });

  it("counts a Free project by today's checks", () => {
    const free: AiCheckSummary = { ...pro(0, 0), planTier: "free", level: 0, monthlyLimit: null, dailyLimit: 50, usedToday: 50 };
    expect(aiCheckStatus(free)).toMatchObject({ limit: 50, used: 50, ownLeft: 0, status: "Paused" });
  });
});

const sale = vi.hoisted(() => ({ on: true }));
vi.mock("@/lib/ai-check-packs", async (original) => Object.defineProperty({ ...await original<object>() }, "AI_CHECKS_ON_SALE", { get: () => sale.on }));

describe("AiChecksBillingView", () => {
  afterEach(() => { sale.on = true; });

  it("shows nothing to buy while sales are off, but still lets a running level be lowered", () => {
    sale.on = false;
    const view = (level: number) => renderToStaticMarkup(createElement(AiChecksBillingView, { summary: { ...pro(0, 0), level }, projectId: "p1" }));
    expect(view(0)).not.toMatch(/Top up, one-time|id="ai-check-level"/);
    expect(view(0)).toContain("available right now");
    expect(view(5_000)).toContain("+5,000 a month");
    expect(view(5_000)).not.toContain("+20,000 a month");
  });

  it("keeps everything a customer with a bought pack sees while sales are off, on Pro and on Free", () => {
    const topups = [
      { checks: 10_000, remaining: 4_200, createdAt: Date.UTC(2026, 10, 3), expiresAt: Date.UTC(2027, 10, 3), expired: false },
      { checks: 30_000, remaining: 100, createdAt: Date.UTC(2025, 9, 1), expiresAt: Date.UTC(2026, 9, 1), expired: true },
    ];
    const held: AiCheckSummary = { ...pro(7_000, 4_200), topups };
    for (const summary of [held, { ...held, planTier: "free" as const, level: 0, monthlyLimit: null, dailyLimit: 50, usedToday: 50 }]) {
      const view = () => renderToStaticMarkup(createElement(AiChecksBillingView, { summary, projectId: "p1" }));
      sale.on = true;
      const before = view();
      sale.on = false;
      const after = view();
      for (const kept of ["Using top-ups", "4,200", "Nov 3, 2027", "Expired", "Top-up history", "Last 30 days", "add a key"]) {
        expect(before).toContain(kept);
        expect(after).toContain(kept);
      }
      expect(after.includes("when they run out")).toBe(before.includes("when they run out"));
      expect(after).not.toContain("Top up, one-time");
    }
  });

  it("offers the monthly level dropdown only on paid plans", () => {
    const paid = renderToStaticMarkup(createElement(AiChecksBillingView, { summary: pro(0, 0), projectId: "p1" }));
    expect(paid).toContain('id="ai-check-level"');
    expect(paid).toContain("when they run out");
    const free = renderToStaticMarkup(createElement(AiChecksBillingView, { summary: { ...pro(0, 0), planTier: "free", monthlyLimit: null, dailyLimit: 50 }, projectId: "p1" }));
    expect(free).not.toContain('id="ai-check-level"');
    expect(free).toContain("Monthly levels come with Pro or Team");
    expect(free).not.toContain("when they run out");
  });
});

describe("requestAiChecks", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("returns no url when a level change is applied in place, and throws the server message on failure", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ok: true })));
    await expect(requestAiChecks("p1", { level: 20_000 })).resolves.toBeNull();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "Monthly AI check levels come with Pro or Team" }, { status: 403 })));
    await expect(requestAiChecks("p1", { level: 20_000 })).rejects.toThrow("come with Pro or Team");
  });
});
