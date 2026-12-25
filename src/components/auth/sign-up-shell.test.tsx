// @vitest-environment node
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { plans } from "@/lib/pricing-plans";
import { EDGE_DEPTH, EDGE_LENGTH, edgeCells } from "./auth-frame";
import { SIGN_UP_CROP, SIGN_UP_STEPS, SignUpShell } from "./sign-up-shell";

describe("sign-up page", () => {
  it("states the free plan from the plan list and mentions the founding deal only when it runs", () => {
    const plain = renderToStaticMarkup(<SignUpShell><form /></SignUpShell>);
    expect(plain).toContain(plans[0].spans);
    expect(plain).toContain(plans[0].retention);
    expect(plain).toContain("No card");
    expect(plain).not.toContain("40% off");
    expect(renderToStaticMarkup(<SignUpShell founding><form /></SignUpShell>)).toContain("40% off");
  });

  it("says what the trial costs and needs, and never that no card is needed, after a paid plan was picked", () => {
    const pro = renderToStaticMarkup(<SignUpShell choice={{ plan: "pro", interval: "monthly" }}><form /></SignUpShell>);
    expect(pro).toContain("Try Pro free");
    expect(pro).toContain("7 days free, then $19 a month. You add a card at checkout.");
    expect(pro).not.toContain("No card");
    const team = renderToStaticMarkup(<SignUpShell choice={{ plan: "team", interval: "annual" }}><form /></SignUpShell>);
    expect(team).toContain("7 days free, then $372 a year.");
  });

  it("keeps every step's frame inside the part of the trace that is shown", () => {
    for (const { mark } of SIGN_UP_STEPS) {
      expect(mark.x).toBeGreaterThanOrEqual(0);
      expect(mark.y).toBeGreaterThanOrEqual(0);
      expect(mark.x + mark.w).toBeLessThanOrEqual(SIGN_UP_CROP.x + SIGN_UP_CROP.w);
      expect(mark.y + mark.h).toBeLessThanOrEqual(SIGN_UP_CROP.y + SIGN_UP_CROP.h);
    }
  });

  it("gives the page one main heading, set outside the form", () => {
    const html = renderToStaticMarkup(<SignUpShell><form /></SignUpShell>);
    expect(html.match(/<h1[\s>]/g)).toHaveLength(1);
    expect(html.indexOf("<h1")).toBeLessThan(html.indexOf("<form"));
  });

  it("keeps the dark side of the dissolving edge solid all the way along, so no paper shows through the join", () => {
    for (const p of [0, 0.3, 0.72, 1]) {
      const solid = new Set(edgeCells(p).filter((c) => c.at === EDGE_DEPTH - 1).map((c) => c.along));
      expect(solid.size).toBe(EDGE_LENGTH);
    }
  });
});
