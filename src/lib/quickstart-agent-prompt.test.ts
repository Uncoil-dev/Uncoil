import { describe, expect, it } from "vitest";

import { agentLinks, agentPromptMarkdown, buildAgentPrompt } from "./quickstart-agent-prompt";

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
    expect(prompt).toContain("Run: uncoil doctor");
    expect(prompt).toContain("Run: uncoil login");
    expect(prompt).not.toContain("npx");
    expect(prompt).not.toContain("uncoil-doctor");
    expect(buildAgentPrompt({ lang: "python", region: "us", projectId: "p1" })).toContain("uncoil login --region us");
  });

  it.each([
    ["python", "uncoil.claude_agent_tracer("],
    ["typescript", "new UncoilClaudeAgent("],
  ] as const)("tells a %s project on the Claude Agent SDK to use the tracer and keep its own hooks", (lang, tracer) => {
    const prompt = buildAgentPrompt({ lang, region: "eu", projectId: "p1" });
    expect(prompt).toMatch(/uses the Claude Agent SDK, (uncoil\.)?init\(\) does not record it/);
    expect(prompt).toContain(tracer);
    expect(prompt).toContain("tracer.watch(query(");
    expect(prompt).toContain("append them to the lists in tracer.hooks()");
  });

  it("tells Next.js projects to keep the model libraries out of the bundle, and only for TypeScript", () => {
    const line = 'serverExternalPackages: ["@uncoil.dev/sdk", "openai", "@anthropic-ai/sdk"]';
    expect(buildAgentPrompt({ lang: "typescript", region: "eu", projectId: "p1" })).toContain(line);
    expect(buildAgentPrompt({ lang: "python", region: "eu", projectId: "p1" })).not.toContain("Next.js");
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

  it("states the project's region and the matching UNCOIL_REGION value", () => {
    const eu = buildAgentPrompt({ lang: "typescript", region: "eu", projectId: "p1" });
    const us = buildAgentPrompt({ lang: "python", region: "us", projectId: "p1" });
    expect(eu).toContain("This project is in the Europe region (UNCOIL_REGION=eu, host eu.cloud.uncoil.dev).");
    expect(us).toContain("This project is in the United States region (UNCOIL_REGION=us, host us.cloud.uncoil.dev).");
  });
});

describe("agentLinks", () => {
  const prompt = buildAgentPrompt({ lang: "typescript", region: "eu", projectId: "p1" });

  it("opens Claude Code and Cursor with the whole prompt filled in", () => {
    const links = agentLinks(prompt);
    const claude = new URL(links.find((l) => l.id === "claude-code")!.href);
    const cursor = new URL(links.find((l) => l.id === "cursor")!.href);
    expect(claude.protocol).toBe("claude-cli:");
    expect(claude.searchParams.get("q")).toBe(prompt);
    expect(cursor.origin + cursor.pathname).toBe("https://cursor.com/link/prompt");
    expect(cursor.searchParams.get("text")).toBe(prompt);
  });

  it("drops a button when the prompt is too long for that app", () => {
    expect(agentLinks("x".repeat(5001)).map((l) => l.id)).toEqual(["cursor"]);
    expect(agentLinks("x".repeat(10_001))).toEqual([]);
  });

  it("never puts an API key in a link", () => {
    for (const link of agentLinks(`${prompt}\nUNCOIL_API_KEY=uncoil_sk_live_eu_secret`)) {
      expect(link.href).not.toContain("uncoil_sk_");
    }
  });
});

describe("agentPromptMarkdown", () => {
  it("adds a title and puts commands and code in code formatting, keeping every step", () => {
    const prompt = buildAgentPrompt({ lang: "typescript", region: "eu", projectId: "p1" });
    const md = agentPromptMarkdown(prompt);
    expect(md.startsWith("# Set up Uncoil tracing\n")).toBe(true);
    expect(md).toContain("Run: `npx @uncoil.dev/sdk login`");
    expect(md).toMatch(/```\n {3}import \{ init \} from "@uncoil.dev\/sdk";\n {3}await init\(\).ready;\n {3}```/);
    for (let step = 1; step <= 7; step += 1) expect(md).toContain(`\n${step}. `);
  });
});
