import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildAgentPrompt } from "@/lib/quickstart-agent-prompt";
import { scoreSnippet } from "@/lib/score-snippets";
import { SNIPPETS as SETUP_PAGE_SNIPPETS } from "@/components/dashboard/configure-tracing";
import { FIRST_TRACE_SNIPPETS } from "@/components/dashboard/first-trace-snippet";
import { INSTALL_COMMANDS, LIBRARY_SETUPS, SETUP_SNIPPETS as SNIPPETS } from "@/lib/setup-snippets";

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

describe("quickstart instrument snippets", () => {
  it("turns on tracing in Python with uncoil.init() and no sample model data", () => {
    const code = SNIPPETS.python.code;
    expect(code).toMatch(/^import uncoil$/m);
    expect(code).toMatch(/^uncoil\.init\(\)/m);
    expect(code).not.toContain("What is Uncoil?");
  });

  it("turns on tracing in TypeScript with init() and no sample model data", () => {
    const code = SNIPPETS.typescript.code;
    expect(code).toMatch(/^const tracing = init\(\);/m);
    expect(code).toContain("await tracing.ready;");
    expect(code).not.toContain("What is Uncoil?");
  });

  it("marks the agent and its tools, because init() alone splits one agent run up and leaves its tools out", () => {
    expect(SNIPPETS.python.code).toMatch(/^@uncoil\.observe\(type="tool"\).*\ndef /m);
    expect(SNIPPETS.python.code).toMatch(/^@uncoil\.trace_agent\(name="my-agent"\).*\ndef /m);
    expect(SNIPPETS.typescript.code).toMatch(/= observe\([\s\S]*\{ type: "tool" \}\)/);
    expect(SNIPPETS.typescript.code).toMatch(/= traceAgent\([\s\S]*\{ name: "my-agent" \}\)/);
  });

  it("links to the framework setups, where the snippet differs", () => {
    for (const { code } of Object.values(SNIPPETS)) expect(code).toContain("https://www.uncoil.dev/docs/provider-integrations");
  });

  it("says what differs for LangChain, Next.js and agents that yield their answer, because the plain code splits or breaks there", () => {
    const { python, typescript } = SNIPPETS;
    expect(python.code).toMatch(/^# LangGraph: init\(\) is enough on its own\.$/m);
    expect(python.code).toMatch(/^# LangChain in your own loop: leave out uncoil\.init\(\), and observe on @tool functions,\n# or those steps count twice\.\n# Add trace_agent, [^\n]*\n#   config=\{"callbacks": \[uncoil\.langgraph_callback\(\)\]\}$/m);
    expect(typescript.code).toMatch(/^\/\/ Next\.js: move init\(\) to instrumentation\.ts and delete both lines with tracing\./m);
    expect(typescript.code).toMatch(/LangGraph[^:\n]*: use its handler alone\. Delete both lines with tracing/);
    for (const { code } of [python, typescript]) expect(code).toContain("It must return its answer, not yield it");
  });

  it("shows an app with many customers how to say who each run is for", () => {
    expect(SNIPPETS.python.code).toMatch(/^#   answer = uncoil\.trace_agent\(client=client, .*end_user_id=customer_id, session_id=chat_id\)\(run_agent\)\(question\)$/m);
    expect(SNIPPETS.typescript.code).toMatch(/^\/\/   const answer = await traceAgent\(runAgent, \{.*endUserId: customerId, sessionId: chatId \}\)\(question\);$/m);
  });

  it("gives the same code in the empty Tracing page and the setup page", () => {
    for (const lang of ["python", "typescript"] as const) {
      expect(FIRST_TRACE_SNIPPETS[lang]).toBe(SNIPPETS[lang].code);
      expect(SETUP_PAGE_SNIPPETS[lang].code).toBe(SNIPPETS[lang].code);
    }
  });
});

describe("Claude Agent SDK, which init() cannot see", () => {
  it.each([
    ["python", "uncoil.claude_agent_tracer("],
    ["typescript", "new UncoilClaudeAgent("],
  ] as const)("gets its own working %s code wherever a setup snippet calls init()", (lang, tracer) => {
    for (const code of [SNIPPETS[lang].code, SETUP_PAGE_SNIPPETS[lang].code, FIRST_TRACE_SNIPPETS[lang]]) {
      expect(code).toContain("Claude Agent SDK: init() does not see it. Use this for it:");
      expect(code).toContain(tracer);
      expect(code).toContain("tracer.hooks()");
      expect(code).toContain("tracer.watch(run");
    }
  });
});

describe("Next.js, which hides the model libraries from init()", () => {
  it("gets its next.config line in every TypeScript setup snippet and in no Python one", () => {
    for (const snippets of [
      { typescript: SNIPPETS.typescript.code, python: SNIPPETS.python.code },
      { typescript: SETUP_PAGE_SNIPPETS.typescript.code, python: SETUP_PAGE_SNIPPETS.python.code },
      FIRST_TRACE_SNIPPETS,
    ]) {
      expect(snippets.typescript).toMatch(/next\.config[\s\S]*serverExternalPackages[\s\S]*"@uncoil\.dev\/sdk", "openai", "@anthropic-ai\/sdk"/);
      expect(snippets.python).not.toContain("Next.js");
    }
  });
});

describe("setup code for one model library", () => {
  const code = (lang: keyof typeof LIBRARY_SETUPS, id: string) => LIBRARY_SETUPS[lang].find((item) => item.id === id)?.code ?? "";

  it("wraps the Gemini client, because init() does not see Gemini", () => {
    expect(code("python", "gemini")).toContain("client = uncoil.wrap_google_genai(genai.Client())");
    expect(code("typescript", "gemini")).toContain("const ai = wrapGoogleGenAI(new GoogleGenAI(");
    for (const lang of ["python", "typescript"] as const) expect(code(lang, "gemini")).not.toMatch(/init\(\)|tracing\.ready/);
    expect(SNIPPETS.python.code).toContain("client = uncoil.wrap_google_genai(genai.Client())");
    expect(SNIPPETS.typescript.code).toContain("const ai = wrapGoogleGenAI(new GoogleGenAI(");
  });

  it("uses the LangChain callback without init() running, because both together record a model call twice", () => {
    expect(code("python", "langchain")).not.toMatch(/^\s*uncoil\.init\(\)/m);
    expect(code("python", "langchain")).toMatch(/^@uncoil\.trace_agent\([\s\S]*tracing = \{"callbacks": \[uncoil\.langgraph_callback\(\)\]\}/m);
    expect(code("python", "langchain")).toContain("Don't add uncoil.init() or observe");
  });

  it.each(["gemini", "other"])("marks the agent and its tools and sends the last steps after a crash for %s", (id) => {
    expect(code("python", id)).toMatch(/^atexit\.register\(uncoil\.flush\)[\s\S]*^@uncoil\.observe\(type="tool"\)\ndef [\s\S]*^@uncoil\.trace_agent\(/m);
    expect(code("typescript", id)).toMatch(/= observe\([\s\S]*= traceAgent\([\s\S]*\.finally\(\(\) => flush\(\)\);/);
  });

  it("shows the Vercel AI SDK code itself: the model, the tools and the agent, sent after a crash too", () => {
    expect(code("typescript", "vercel")).toMatch(/wrapLanguageModel\(\{[\s\S]*uncoilMiddleware\(\)[\s\S]*traceTools\([\s\S]*= traceAgent\([\s\S]*\.finally\(\(\) => flush\(\)\);/);
  });

  it.each(["gemini", "vercel", "other"])("starts the %s agent without a top-level await, which a CommonJS project can't run", (id) => {
    expect(code("typescript", id)).toMatch(/^runAgent\("your question"\)/m);
    expect(code("typescript", id)).not.toMatch(/^await /m);
  });

  it("turns on tracing and marks the agent and a tool in the short code, with no top-level await", () => {
    expect(code("python", "openai")).toMatch(/^uncoil\.init\(\)[\s\S]*^@uncoil\.observe\(type="tool"\).*\ndef [\s\S]*^@uncoil\.trace_agent\(name="my-agent"\).*\ndef /m);
    expect(code("typescript", "openai")).toMatch(/= init\(\);[\s\S]*= observe\([\s\S]*= traceAgent\([\s\S]*await tracing\.ready;/);
    for (const lang of ["typescript", "nextjs"] as const) expect(code(lang, "openai")).not.toMatch(/^await /m);
  });

  it("gives Next.js its two extra files, because it hides the model libraries from init()", () => {
    expect(code("nextjs", "openai")).toMatch(/instrumentation\.ts[\s\S]*await init\(\)\.ready;[\s\S]*next\.config\.ts[\s\S]*serverExternalPackages/);
    expect(LIBRARY_SETUPS.nextjs.map((item) => item.id)).toEqual(LIBRARY_SETUPS.typescript.map((item) => item.id));
  });

  it("shows the Claude Agent SDK tracer as code, not as comments", () => {
    expect(code("python", "claude")).toMatch(/^tracer = uncoil\.claude_agent_tracer\(/m);
    expect(code("typescript", "claude")).toMatch(/^const tracer = new UncoilClaudeAgent\(/m);
  });
});

describe("quickstart snippets match the published SDKs", () => {
  const tsIndex = read("packages/ts-sdk/src/index.ts");
  const pyInit = read("packages/python-sdk/src/uncoil/__init__.py");
  const tsPackage = JSON.parse(read("packages/ts-sdk/package.json")) as { name: string };

  it("installs the package names the SDKs publish", () => {
    expect(SNIPPETS.typescript.install).toBe(`npm install ${tsPackage.name}`);
    expect(INSTALL_COMMANDS.typescript).toBe(SNIPPETS.typescript.install);
    expect(INSTALL_COMMANDS.python).toBe('pip install "uncoil-sdk[login]"');
    expect(read("packages/python-sdk/pyproject.toml")).toMatch(/^login = \[/m);
    expect(read("packages/python-sdk/pyproject.toml")).toMatch(new RegExp(`^name = "${SNIPPETS.python.install.replace("pip install ", "")}"$`, "m"));
  });

  it("only imports names the TypeScript SDK exports", () => {
    for (const code of [SNIPPETS.typescript.code, scoreSnippet("typescript", "p1"), ...[...LIBRARY_SETUPS.typescript, ...LIBRARY_SETUPS.nextjs].map((item) => item.code)]) {
      const names = /import \{([^}]+)\} from ['"]@uncoil\.dev\/sdk['"]/.exec(code)?.[1].split(",").map((name) => name.trim()) ?? [];
      expect(names.length).toBeGreaterThan(0);
      for (const name of names) expect(tsIndex).toMatch(new RegExp(`export (?:async )?(?:function|class|const) ${name}\\b|export \\{[^}]*\\b${name}\\b[^}]*\\}`));
    }
  });

  it("only imports names the Python SDK defines", () => {
    const names = /from uncoil import ([^\n]+)/.exec(scoreSnippet("python", "p1"))?.[1].split(",").map((name) => name.trim()) ?? [];
    expect(names).toEqual(["UncoilClient", "trace_agent", "current_run_id"]);
    for (const name of names) expect(pyInit).toMatch(new RegExp(`^(?:def|class) ${name}\\b`, "m"));
    expect(pyInit).toMatch(/^from \.auto import init\b/m);
  });

  it("uses score options both SDKs accept", () => {
    expect(tsIndex).toMatch(/score\(traceId: string, name: string, value: boolean \| number \| string, options: ScoreOptions/);
    expect(tsIndex).toMatch(/interface ScoreOptions \{\s*dataType\?:/);
    expect(pyInit).toMatch(/def score\(self, trace_id: str, name: str, value: .+?, data_type: /);
  });

  it("writes env vars that both SDKs read", () => {
    const names = [...buildAgentPrompt({ lang: "both", region: "eu", projectId: "p1", apiKey: "k" }).matchAll(/^ *(UNCOIL_\w+)=/gm)].map((match) => match[1]);
    expect(names).toEqual(["UNCOIL_API_KEY"]);
    for (const name of names) {
      expect(tsIndex + read("packages/ts-sdk/src/login.ts")).toContain(name);
      expect(pyInit).toContain(name);
    }
  });
});
