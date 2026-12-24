import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { keyEnvLines } from "@/lib/quickstart-env";

const runIds = vi.hoisted(() => ({ current: [] as string[] }));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  return {
    useQuery: (query: Parameters<typeof getFunctionName>[0]) =>
      getFunctionName(query) === "agentRuns:listByProject" ? runIds.current.map((runId) => ({ runId })) : undefined,
    useMutation: () => () => Promise.resolve(null),
  };
});

const { AgentPrompt, KeyStep, METHODS, QuickstartGuide, STEP_INFO, copyOutcome, quickstartSteps } = await import("./quickstart-guide");

const env = keyEnvLines("uncoil_sk_live_eu_••••••••abcd", "eu");

describe("quickstart key step", () => {
  it("leaves the key step out of coding agent setup, because the agent's sign-in makes the project a new key", () => {
    expect(quickstartSteps("agent")).toEqual(["method", "verify"]);
    expect(quickstartSteps("manual")).toContain("key");
  });

  it("starts on the coding agent setup, which records the whole run, and keeps the one-line gateway last", () => {
    runIds.current = [];
    const html = renderToStaticMarkup(createElement(QuickstartGuide, { projectId: "p1" }));
    const pressed = html.match(/<button[^>]*aria-pressed="true"[\s\S]*?<\/button>/g) ?? [];
    expect(pressed).toHaveLength(1);
    expect(pressed[0]).toContain("Use my coding agent");
    expect(html).toContain("Prompt for your coding agent");
    expect(METHODS.map((method) => method.id)).toEqual(["agent", "manual", "voice", "gateway"]);
  });

  it("shows no sign-in prompt to someone who starts on the steps for the key they copied", () => {
    runIds.current = [];
    const html = renderToStaticMarkup(createElement(QuickstartGuide, { projectId: "p1", apiKey: "k", startOn: "manual" }));
    expect(html.match(/<button[^>]*aria-pressed="true"[\s\S]*?<\/button>/)?.[0]).toContain("Do it step by step");
    expect(html).not.toContain("Prompt for your coding agent");
  });

  it("says before the choice is made that the gateway leaves tools out", () => {
    runIds.current = [];
    const html = renderToStaticMarkup(createElement(QuickstartGuide, { projectId: "p1" }));
    const gateway = html.match(/<button(?:(?!<button)[\s\S])*Change one line[\s\S]*?<\/button>/)?.[0];
    expect(gateway).toContain("Not your tools, so a broken tool won&#x27;t show.");
    expect(quickstartSteps("gateway")).toEqual(["method", "gateway", "verify"]);
  });

  it("shows on the gateway choice which address the one line changes, from the provider to Uncoil", () => {
    runIds.current = [];
    const html = renderToStaticMarkup(createElement(QuickstartGuide, { projectId: "p1" }));
    expect(html).toContain("https://api.openai.com/v1");
    expect(html).toMatch(/cloud\.uncoil\.dev\/api\/gateway\/openai\/v1/);
  });

  it("sets up Retell and Vapi with an address and a test call, without code or a language", () => {
    runIds.current = [];
    expect(quickstartSteps("voice")).toEqual(["method", "voice", "verify"]);
    const html = renderToStaticMarkup(createElement(QuickstartGuide, { projectId: "p1", startOn: "voice" }));
    expect(html).toContain("Step 3: First call");
    expect(html).not.toContain('aria-label="Language"');
    expect(html).not.toContain("Prompt for your coding agent");
  });

  it("offers to copy the key while the one-time key is still available", () => {
    const html = renderToStaticMarkup(createElement(KeyStep, { projectId: "p1", shown: env, copyEnv: env, hasKey: true, done: null, onCopy: () => {} }));
    expect(html).toContain("Copy");
    expect(html).not.toContain("/api-keys");
  });

  it("links to a new key for the current project when the one-time key is gone", () => {
    const html = renderToStaticMarkup(createElement(KeyStep, { projectId: "p1", shown: env, copyEnv: env, hasKey: false, done: null, onCopy: () => {} }));
    expect(html).toContain('href="/dashboard/p1/api-keys"');
    expect(html).toContain("Create a key");
    expect(html).not.toContain("<button");
  });
});

describe("quickstart coding agent prompt", () => {
  it("shows the whole prompt with a copy for the picked agent, a Markdown copy and every agent to pick", () => {
    const html = renderToStaticMarkup(createElement(AgentPrompt, { prompt: "Set up Uncoil tracing in this project.", done: null, failed: null, onCopy: () => {} }));
    expect(html).toContain("Set up Uncoil tracing in this project.");
    expect(html).toContain("Copy for Claude Code");
    expect(html).toContain("Copy as Markdown");
    for (const agent of ["Codex", "Cursor", "Grok"]) expect(html).toContain(`>${agent}</button>`);
  });
});

describe("quickstart connected state", () => {
  const render = () => renderToStaticMarkup(createElement(QuickstartGuide, { projectId: "p1" }));

  it("does not report connected after only setup-check runs", () => {
    runIds.current = ["onboarding-3f2a9c1e", "doctor_9f8e7d6c"];
    expect(render()).not.toContain("Connected");
  });

  it("leaves the time estimate to the page header instead of repeating it in the guide", () => {
    runIds.current = [];
    expect(render()).not.toMatch(/minutes/i);
    expect(Object.values(STEP_INFO).filter((info) => /minute/i.test(info.hint))).toEqual([]);
  });

  it("reports connected once the agent sends a run", () => {
    runIds.current = ["doctor_9f8e7d6c", "run_a1b2c3"];
    expect(render()).toContain("Connected");
  });
});

describe("quickstart copy", () => {
  it("reports no copy and shows a select fallback when the clipboard write is rejected", async () => {
    vi.stubGlobal("navigator", { clipboard: { writeText: () => Promise.reject(new Error("denied")) } });
    expect(await copyOutcome("env", "KEY=1")).toBeNull();
    vi.stubGlobal("navigator", { clipboard: { writeText: () => Promise.resolve() } });
    expect(await copyOutcome("env", "KEY=1")).toBe("env");
    vi.unstubAllGlobals();
    const html = renderToStaticMarkup(createElement(KeyStep, { projectId: "p1", shown: env, copyEnv: env, hasKey: true, done: null, failed: "env", onCopy: () => {} }));
    expect(html).toContain("Copy failed");
    expect(html).toContain("select-all");
    expect(html).not.toContain("Copied");
  });
});

describe("quickstart progress counter", () => {
  it("shows one part label above the step instead of a second step counter", () => {
    runIds.current = [];
    const html = renderToStaticMarkup(createElement(QuickstartGuide, { projectId: "p1" }));
    expect(html).not.toContain("Setup · step");
    expect(html).toContain("Part 1 of 2 · ");
    expect(html).toContain('aria-current="step"');
  });
});
