import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { onboardingSteps } from "@/components/onboarding/onboarding-progress";
import { SetupPage, SetupProgress } from "./setup-page";
import { SetupScene, sceneLabels } from "./setup-scene";
import { agentRunsForPanel } from "./setup-runs-panel";
import { codingAgentPrompt } from "./api-key-step";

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

  it("keeps the progress row clear of the header scene on wide screens", () => {
    const page = (scene?: unknown) => renderToStaticMarkup(
      createElement(SetupPage, { eyebrow: "Setup", title: "Send your first run", purpose: "Run it once.", progress: createElement("p", null, "progress"), scene } as never, createElement("p", null, "body")),
    );
    expect(page(createElement(SetupScene, { kind: "run" }))).toContain('class="mt-5 xl:pr-[324px]"');
    expect(page()).toContain('class="mt-5"');
  });

  it("labels each step's header scene and shows the arrived state", () => {
    expect(renderToStaticMarkup(createElement(SetupScene, { kind: "key" }))).toContain("Your agent");
    expect(renderToStaticMarkup(createElement(SetupScene, { kind: "project" }))).toContain("my-first-agent");
    expect(sceneLabels("run", false).right).toBe("Uncoil, listening");
    expect(renderToStaticMarkup(createElement(SetupScene, { kind: "run", arrived: true }))).toContain("First run received");
  });

  it("puts the steps on the left and the aside after them when a page has one", () => {
    const html = renderToStaticMarkup(createElement(SetupPage, { eyebrow: "Setup", title: "Copy your key", purpose: "Once.", aside: createElement("p", null, "runs list") } as never, createElement("p", null, "body")));
    expect(html.indexOf("Copy your key")).toBeLessThan(html.indexOf("body"));
    expect(html.indexOf("body")).toBeLessThan(html.indexOf("runs list"));
  });

  it("lists only the agent's own runs beside setup, skipping the connection test and doctor runs", () => {
    const runs = [{ runId: "onboarding-1" }, { runId: "doctor_2" }, { runId: "run-3" }, { runId: "run-4" }];
    expect(agentRunsForPanel(runs).map((run) => run.runId)).toEqual(["run-3", "run-4"]);
    expect(agentRunsForPanel(undefined)).toEqual([]);
  });

  it("puts the key and region into the coding agent prompt and asks for one run", () => {
    const prompt = codingAgentPrompt("uncoil_sk_live_abc", "eu");
    expect(prompt).toContain("UNCOIL_API_KEY=uncoil_sk_live_abc");
    expect(prompt).toContain("UNCOIL_REGION=eu");
    expect(prompt).toMatch(/run the agent once/);
    expect(prompt).toContain("uncoil.claude_agent_tracer(");
    expect(prompt).toContain("new UncoilClaudeAgent(");
  });
});
