import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { onboardingSteps } from "@/components/onboarding/onboarding-progress";
import { SetupPage, SetupProgress } from "./setup-page";

describe("SetupPage", () => {
  it("marks only the current step in the progress list and ticks the earlier ones", () => {
    const html = renderToStaticMarkup(createElement(SetupProgress, { steps: onboardingSteps, activeIndex: 1 }));
    expect(html.match(/aria-current="step"/g)).toHaveLength(1);
    expect(html).toMatch(/aria-current="step"[^>]*>.*API key<span class="sr-only"> \(current\)/);
    expect(html).toContain("Create project<span class=\"sr-only\"> (done)");
    expect(html).not.toContain("Send first run<span class=\"sr-only\"> (");
  });

  it("puts title, purpose and progress above the content", () => {
    const html = renderToStaticMarkup(
      createElement(SetupPage, { eyebrow: "Setup", title: "Send your first run", purpose: "Run it once.", progress: createElement("p", null, "progress") } as never, createElement("p", null, "body")),
    );
    expect(html.indexOf("Send your first run")).toBeLessThan(html.indexOf("progress"));
    expect(html.indexOf("progress")).toBeLessThan(html.indexOf("body"));
  });
});
