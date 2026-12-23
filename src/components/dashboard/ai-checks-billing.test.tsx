import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AiChecksBillingView, aiCheckStatus, requestAiChecks, type AiCheckSummary } from "./ai-checks-billing";

const days = Array.from({ length: 30 }, (_, i) => ({ day: `2026-11-${String(i + 1).padStart(2, "0")}`, judge: i, tests: 1 }));
const pro = (usedThisMonth: number, topupChecksLeft: number): AiCheckSummary => ({ planTier: "pro", level: 5_000, monthlyLimit: 7_000, usedThisMonth, dailyLimit: null, usedToday: 0, freePaused: false, returnsPaused: null, topupChecksLeft, topups: [], days, alerts: true });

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

  it("reads Paused, and says why, when the free budget shared by all projects is used up", () => {
    const paused: AiCheckSummary = { ...pro(0, 0), planTier: "free", level: 0, monthlyLimit: null, dailyLimit: 50, usedToday: 3, freePaused: true };
    expect(aiCheckStatus(paused)).toMatchObject({ used: 3, ownLeft: 0, status: "Paused" });
    expect(renderToStaticMarkup(createElement(AiChecksBillingView, { summary: paused, projectId: "p1", forSale: true }))).toMatch(/paused until the 1st[\s\S]*Add your own AI key/);
  });
});

describe("AiChecksBillingView", () => {
  it("offers the monthly level dropdown only on paid plans", () => {
    const paid = renderToStaticMarkup(createElement(AiChecksBillingView, { summary: pro(0, 0), projectId: "p1", forSale: true }));
    expect(paid).toContain('id="ai-check-level"');
    expect(paid).toContain("when they run out");
    const free = renderToStaticMarkup(createElement(AiChecksBillingView, { summary: { ...pro(0, 0), planTier: "free", monthlyLimit: null, dailyLimit: 50 }, projectId: "p1", forSale: true }));
    expect(free).not.toContain('id="ai-check-level"');
    expect(free).toContain("Monthly levels come with Pro or Team");
    expect(free).not.toContain("when they run out");
  });
});

describe("when our AI isn't answering", () => {
  const view = (summary: AiCheckSummary, forSale: boolean | null) => renderToStaticMarkup(createElement(AiChecksBillingView, { summary, projectId: "p1", forSale }));

  it("offers no pack and no higher level, says whose problem it is, and still lets a level be stopped", () => {
    const html = view(pro(0, 0), false);
    expect(html).toMatch(/can&#x27;t be bought[\s\S]*problem on our side, not your limit/);
    expect(html).not.toContain("$10<");
    expect(html).toContain('<option value="0"');
    expect(html).toContain('<option value="5000"');
    expect(html).not.toContain('<option value="20000"');
    expect(view({ ...pro(0, 0), level: 0 }, false)).not.toContain('id="ai-check-level"');
  });

  it("keeps the packs off until it knows, but never the level, so one can always be stopped", () => {
    expect(view(pro(0, 0), null)).toMatch(/<button[^>]*disabled=""/);
    expect(view(pro(0, 0), true)).not.toMatch(/<button[^>]*disabled=""/);
    expect(view(pro(0, 0), null)).not.toMatch(/<select[^>]*disabled/);
  });

  it("says when failed calls use a check", () => {
    expect(view(pro(0, 0), true)).not.toContain("comes back empty");
    expect(view({ ...pro(0, 0), returnsPaused: "day" }, true)).toContain("Until midnight UTC, a call that times out or comes back empty uses a check.");
    expect(view({ ...pro(0, 0), returnsPaused: "month" }, true)).toContain("Until the 1st, a call");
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
