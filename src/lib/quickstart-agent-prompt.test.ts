import { describe, expect, it } from "vitest";

import { buildAgentPrompt } from "./quickstart-agent-prompt";

describe("buildAgentPrompt", () => {
  it("walks the agent through login, init and the setup check for TypeScript", () => {
    const prompt = buildAgentPrompt({ lang: "typescript", region: "eu", projectId: "p1" });
    expect(prompt).toContain("npm install @uncoil.dev/sdk");
    expect(prompt).toContain("npx @uncoil.dev/sdk login");
    expect(prompt).not.toContain("--region us");
    expect(prompt).toContain('import { init } from "@uncoil.dev/sdk"');
    expect(prompt).toContain("npx @uncoil.dev/sdk doctor");
  });

  it("uses the Python package, init and doctor for Python", () => {
    const prompt = buildAgentPrompt({ lang: "python", region: "eu", projectId: "p1" });
    expect(prompt).toContain("pip install uncoil-sdk");
    expect(prompt).toContain("uncoil.init()");
    expect(prompt).toContain("uncoil-doctor");
  });

  it("signs in to the US region when the dashboard runs there", () => {
    expect(buildAgentPrompt({ lang: "typescript", region: "us", projectId: "p1" })).toContain("npx @uncoil.dev/sdk login --region us");
  });

  it("keeps the steps in the documented order", () => {
    const prompt = buildAgentPrompt({ lang: "typescript", region: "eu", projectId: "p1" });
    const order = ["Look at the project", "Install", "login", "init()", "doctor", "Run the agent once"].map((s) => prompt.indexOf(s));
    expect(order.every((at) => at >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it("ends with the project's tracing link in its region and drops stale claims", () => {
    const eu = buildAgentPrompt({ lang: "python", region: "eu", projectId: "p1" });
    expect(eu).toContain("https://eu.cloud.uncoil.dev/dashboard/p1/tracing");
    expect(buildAgentPrompt({ lang: "typescript", region: "us", projectId: "p1" })).toContain("https://us.cloud.uncoil.dev/dashboard/p1/tracing");
    expect(eu).not.toContain("does not read .env.local");
    expect(eu).not.toContain("python-dotenv");
    expect(eu).toContain('under "Traces will land in"');
  });
});
