// @vitest-environment node
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { plans } from "@/lib/pricing-plans";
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

  it("keeps every step's frame inside the part of the trace that is shown", () => {
    for (const { mark } of SIGN_UP_STEPS) {
      expect(mark.x).toBeGreaterThanOrEqual(0);
      expect(mark.y).toBeGreaterThanOrEqual(0);
      expect(mark.x + mark.w).toBeLessThanOrEqual(SIGN_UP_CROP.x + SIGN_UP_CROP.w);
      expect(mark.y + mark.h).toBeLessThanOrEqual(SIGN_UP_CROP.y + SIGN_UP_CROP.h);
    }
  });
});
