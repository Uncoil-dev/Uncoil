import { describe, expect, it } from "vitest";
import { referralSteps } from "./referral-link-builder";

describe("referral trip", () => {
  it("carries the cleaned code from the link to the stored campaign", () => {
    const steps = referralSteps("anna_k");
    expect(steps[0].detail).toBe("uncoil.dev/?ref=anna_k");
    expect(steps[3].detail).toBe("newsletter-footer|ref:anna_k");
  });

  it("shows a sample code until a name is typed", () => {
    expect(referralSteps(null)[0].detail).toContain("?ref=your-name");
  });
});

describe("refer page trip", () => {
  it("shows the code typed at the top in every hop, cleaned the same way as the link", async () => {
    const { createElement } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { ReferTrip } = await import("./refer/refer-trip");
    const html = renderToStaticMarkup(createElement(ReferTrip, { handle: "Anna K!" }));
    expect(html).toContain("uncoil.dev/?ref=annak");
    expect(html).toContain("newsletter-footer|ref:annak");
  });
});
