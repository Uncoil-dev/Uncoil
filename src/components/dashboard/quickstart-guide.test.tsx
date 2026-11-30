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

const { KeyStep, QuickstartGuide, quickstartSteps } = await import("./quickstart-guide");

const env = keyEnvLines("uncoil_sk_live_eu_••••••••abcd", "eu");

describe("quickstart key step", () => {
  it("puts the key step before the prompt in coding agent setup", () => {
    expect(quickstartSteps("agent")).toEqual(["method", "key", "prompt", "verify"]);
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

describe("quickstart connected state", () => {
  const render = () => renderToStaticMarkup(createElement(QuickstartGuide, { projectId: "p1" }));

  it("does not report connected after only setup-check runs", () => {
    runIds.current = ["onboarding-3f2a9c1e", "doctor_9f8e7d6c"];
    expect(render()).toContain("About 2 minutes");
  });

  it("reports connected once the agent sends a run", () => {
    runIds.current = ["doctor_9f8e7d6c", "run_a1b2c3"];
    expect(render()).toContain("Connected");
  });
});
