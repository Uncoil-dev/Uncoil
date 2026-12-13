import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { onboardingSteps } from "@/components/onboarding/onboarding-progress";
import { SetupPage, SetupProgress } from "./setup-page";
import { SetupScene, sceneLabels } from "./setup-scene";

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

  it("leaves the progress row out when a page has none, as the dashboard quickstart does", () => {
    const html = renderToStaticMarkup(createElement(SetupPage, { eyebrow: "Setup", title: "Send your first run", purpose: "Run it once." } as never, createElement("p", null, "body")));
    expect(html).not.toContain('class="mt-5"');
    expect(html).toContain("body");
  });

  it("labels each step's header scene and shows the arrived state", () => {
    expect(renderToStaticMarkup(createElement(SetupScene, { kind: "key" }))).toContain("Your agent");
    expect(renderToStaticMarkup(createElement(SetupScene, { kind: "project" }))).toContain("my-first-agent");
    expect(sceneLabels("run", false).right).toBe("Uncoil, listening");
    expect(renderToStaticMarkup(createElement(SetupScene, { kind: "run", arrived: true }))).toContain("First run received");
  });
});
