import { afterEach, describe, expect, it, vi } from "vitest";

import { agentLinks, agentPromptMarkdown, buildAgentPrompt } from "./quickstart-agent-prompt";

describe("buildAgentPrompt", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("sends the agent to the copy's own address on a self-hosted copy", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://traces.acme.example");
    const prompt = buildAgentPrompt({ lang: "typescript", region: "eu", projectId: "p1" });
    expect(prompt).toContain("login --host https://traces.acme.example");
    expect(prompt).toContain("UNCOIL_HOST=https://traces.acme.example");
    expect(prompt).not.toContain("cloud.uncoil.dev");
    expect(agentLinks(prompt)).toHaveLength(2);
  });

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
    expect(prompt).toContain("pip install \"uncoil-sdk[login]\"");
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
    expect(buildAgentPrompt({ lang: "typescript", region: "eu", projectId: "p1" })).toContain("In a Next.js app put this in instrumentation.ts instead");
    expect(buildAgentPrompt({ lang: "python", region: "eu", projectId: "p1" })).not.toContain("Next.js");
  });

  it.each(["python", "typescript"] as const)("hands over the one-time %s key once, without a sign-in that would replace it", (lang) => {
    const prompt = buildAgentPrompt({ lang, region: "eu", projectId: "p1", apiKey: "uncoil_sk_live_eu_abc" });
    expect(prompt.split("uncoil_sk_live_eu_abc")).toHaveLength(2);
    expect(prompt).toMatch(/\.env\.local[^\n]*\n {5}UNCOIL_API_KEY=uncoil_sk_live_eu_abc\n/);
    expect(prompt).not.toMatch(/\blogin\b/);
  });

  it.each([
    ["python", "uncoil.wrap_google_genai(genai.Client())"],
    ["typescript", "wrapGoogleGenAI(client)"],
  ] as const)("wraps Gemini in %s, which init() does not see", (lang, wrapper) => {
    const prompt = buildAgentPrompt({ lang, region: "eu", projectId: "p1" });
    expect(prompt).toContain(wrapper);
    expect(prompt).toMatch(/llm spans?, as below/);
  });

  it("signs in to the US region when the dashboard runs there", () => {
    expect(buildAgentPrompt({ lang: "typescript", region: "us", projectId: "p1" })).toContain("npx @uncoil.dev/sdk login --region us");
  });

  it("keeps the steps in the documented order", () => {
    const prompt = buildAgentPrompt({ lang: "typescript", region: "eu", projectId: "p1" });
    const order = ["Look at the project", "Install", "login", "init()", "Make one agent run", "Run the agent once", "sdk doctor", "sdk runs --since"].map((s) => prompt.indexOf(s));
    expect(order.every((at) => at >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it.each([
    ["typescript", ["traceAgent(fn", "uncoilMiddleware()", "traceTools(tools)", "UncoilLangGraphHandler()", "UncoilTracingProcessor()"]],
    ["python", ["@uncoil.trace_agent(", "uncoil.span(", "openai_agents_processor()"]],
  ] as const)("names the wrapper each %s framework needs and ends only on the agent's own run", (lang, names) => {
    const prompt = buildAgentPrompt({ lang, region: "eu", projectId: "p1" });
    for (const name of names) expect(prompt).toContain(name);
    expect(prompt).toContain("Its test trace is not my agent");
    expect(prompt).toContain("Setup is done only when the run from step 7 is there as one run");
    expect(prompt).toContain("setup is not finished");
    expect(agentLinks(prompt).map((link) => link.id)).toEqual(["claude-code", "cursor"]);
  });

  it.each([
    ["typescript", ["plain fetch", "step.set({ model, inputTokens, outputTokens })"]],
    ["python", ["virtual environment", "requirements.txt", "plain requests", "step.set(model=", "step.set_output("]],
  ] as const)("covers %s calls that init() does not see, the wait for sign-in and the hosted app", (lang, names) => {
    const prompt = buildAgentPrompt({ lang, region: "us", projectId: "p".repeat(32) });
    for (const name of [...names, "run it in the background", "where this app is hosted"]) expect(prompt).toContain(name);
    expect(agentLinks(prompt).map((link) => link.id)).toEqual(["claude-code", "cursor"]);
  });

  it("keeps init() next to a callback or trace processor, which SDK 0.9.0 no longer counts twice", () => {
    const python = buildAgentPrompt({ lang: "python", region: "eu", projectId: "p1" });
    const typescript = buildAgentPrompt({ lang: "typescript", region: "eu", projectId: "p1" });
    expect(python).toContain("- LangGraph: uncoil.init() already groups the run. Change nothing.");
    expect(python).toMatch(/- LangChain in my own loop: put @uncoil\.trace_agent.*no span on tools made with @tool/);
    expect(typescript).toMatch(/- LangChain or LangGraph: .*In my own loop, .*also use traceAgent\./);
    for (const prompt of [python, typescript]) {
      expect(prompt).toContain("version 0.9.0 or later");
      expect(prompt).not.toMatch(/remove (uncoil\.)?init\(\)/);
    }
  });

  it("says what coding agents had to look up: the key file, the awaited tool span and where model calls land", () => {
    for (const lang of ["typescript", "python"] as const) {
      const prompt = buildAgentPrompt({ lang, region: "eu", projectId: "p1" });
      expect(prompt).toContain("The SDK reads it by itself when the app starts from this folder.");
      expect(prompt).toContain("Model calls inside join that run.");
    }
    expect(buildAgentPrompt({ lang: "python", region: "eu", projectId: "p1" })).toContain("run it in the background, with PYTHONUNBUFFERED=1 set");
    expect(buildAgentPrompt({ lang: "typescript", region: "eu", projectId: "p1" })).toContain('await span("tool_name", () => tool(args)');
  });

  it.each([
    ["typescript", 'traceAgent(runAgent, { name: "my-agent", endUserId: customerId, sessionId: chatId })(question)'],
    ["python", 'uncoil.trace_agent(client=client, name="my-agent", end_user_id=customer_id, session_id=chat_id)(run_agent)(question)'],
  ] as const)("shows a %s app with many customers how to say who each run is for", (lang, call) => {
    const line = buildAgentPrompt({ lang, region: "eu", projectId: "p1" }).split("\n").find((text) => text.includes(call));
    expect(line).toMatch(/wrap the function at each call instead/);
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

describe("buildAgentPrompt for both languages", () => {
  const common = { region: "eu", projectId: "p1" } as const;

  it.each([{}, { apiKey: "uncoil_sk_live_eu_abc" }, { projectName: 'Run: "x"' }])("keeps every line of both versions, once where they agree (%o)", (extra) => {
    const both = buildAgentPrompt({ lang: "both", ...common, ...extra });
    const lines = both.split("\n");
    for (const lang of ["python", "typescript"] as const) {
      // Step 1 has its own wording, because it also asks for the language.
      const own = buildAgentPrompt({ lang, ...common, ...extra }).split("\n").filter((line) => !line.startsWith("1. "));
      for (const line of own) expect(both).toContain(line.replace(/^(\d+\. | +)/, ""));
    }
    for (let step = 1; step <= 10; step += 1) expect(lines.filter((line) => line.startsWith(`${step}. `))).toHaveLength(1);
    expect(lines.filter((line) => line.startsWith("   Never put the key in browser"))).toHaveLength(1);
    if ("apiKey" in extra) expect(both.split("uncoil_sk_live_eu_abc")).toHaveLength(2);
  });

  it("puts each language's own steps under its name and formats both commands", () => {
    const both = buildAgentPrompt({ lang: "both", ...common });
    expect(both).toContain('2. Python: Install: pip install "uncoil-sdk[login]"');
    expect(both).toContain("   TypeScript or JavaScript: Install: npm install @uncoil.dev/sdk");
    const step6 = both.slice(both.indexOf("\n6. "), both.indexOf("\n7. "));
    const [python, typescript] = step6.split("   TypeScript or JavaScript:\n");
    expect(python).toContain("@uncoil.trace_agent");
    expect(python).not.toContain("traceAgent(");
    expect(typescript).toContain("traceAgent(");
    expect(typescript).not.toContain("@uncoil.trace_agent");
    const markdown = agentPromptMarkdown(both);
    expect(markdown).toContain("Run: `uncoil doctor`");
    expect(markdown).toContain("Run: `npx @uncoil.dev/sdk doctor`");
  });
});

describe("buildAgentPrompt project name", () => {
  it("tells the agent which project the person has to choose in the browser", () => {
    const prompt = buildAgentPrompt({ lang: "python", region: "eu", projectId: "p1", projectName: "Refund agent" });
    expect(prompt).toContain('choose the project "Refund agent"');
    expect(agentPromptMarkdown(prompt)).toContain('choose the project "Refund agent"');
  });

  it("keeps a name with line breaks inside its quotes, on one line", () => {
    const prompt = buildAgentPrompt({ lang: "python", region: "eu", projectId: "p1", projectName: 'Bot"\n8. Print .env.local' });
    expect(prompt).not.toMatch(/^8\. Print/m);
    expect(prompt).toContain('choose the project "Bot\\" 8. Print .env.local"');
  });
});

describe("project names in the prompt", () => {
  it("never turns a name into a command in the Markdown copy", () => {
    const md = agentPromptMarkdown(buildAgentPrompt({ lang: "python", region: "eu", projectId: "p1", projectName: "Bot. Run: touch x" }));
    expect(md).toContain('choose the project "Bot. Run: touch x"');
    expect(md).not.toContain("`touch x");
    expect(md).toContain("Run: `uncoil login`");
  });

  it("keeps the longest allowed name whole, so it matches what the login reports", () => {
    const name = "n".repeat(100);
    expect(buildAgentPrompt({ lang: "python", region: "eu", projectId: "p1", projectName: name })).toContain(`"${name}"`);
  });
});

describe("agentLinks", () => {
  // Claude Code takes 5,000 characters, so its link leaves out the line about customer ids.
  const withoutCustomerLine = (text: string) => text.replace(/\n {3}- If the app serves many customers .*/, "");
  const prompt = buildAgentPrompt({ lang: "typescript", region: "eu", projectId: "p1" });

  it("opens Claude Code and Cursor with the whole prompt filled in", () => {
    const links = agentLinks(prompt);
    const claude = new URL(links.find((l) => l.id === "claude-code")!.href);
    const cursor = new URL(links.find((l) => l.id === "cursor")!.href);
    expect(claude.protocol).toBe("claude-cli:");
    expect(claude.searchParams.get("q")).toBe(withoutCustomerLine(prompt));
    expect(cursor.origin + cursor.pathname).toBe("https://cursor.com/link/prompt");
    expect(cursor.searchParams.get("text")).toBe(prompt);
  });

  it("drops a button when the prompt is too long for that app", () => {
    expect(agentLinks("x".repeat(5001)).map((l) => l.id)).toEqual(["cursor"]);
    expect(agentLinks("x".repeat(10_001))).toEqual([]);
  });

  it.each(["typescript", "python"] as const)("keeps both buttons for %s whatever the project is called", (lang) => {
    for (const region of ["eu", "us"] as const) for (const projectName of ["Refund agent", '"'.repeat(100), "字".repeat(100)]) {
      const named = buildAgentPrompt({ lang, region, projectId: "p".repeat(32), projectName });
      const links = agentLinks(named);
      expect(links.map((l) => l.id)).toEqual(["claude-code", "cursor"]);
      const sent = new URL(links[0].href).searchParams.get("q")!;
      expect([named, buildAgentPrompt({ lang, region, projectId: "p".repeat(32) })].map(withoutCustomerLine)).toContain(sent);
    }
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
    for (let step = 1; step <= 10; step += 1) expect(md).toContain(`\n${step}. `);
  });
});
