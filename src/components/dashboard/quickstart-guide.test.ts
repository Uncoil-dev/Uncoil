import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { frameworkSetup } from "@/lib/framework-setups";
import { keyEnvLines } from "@/lib/quickstart-env";
import { scoreSnippet } from "@/lib/score-snippets";
import { codingAgentPrompt } from "@/components/onboarding/api-key-step";
import { SNIPPETS } from "./quickstart-guide";
import { SNIPPETS as SETUP_PAGE_SNIPPETS } from "./configure-tracing";
import { FIRST_TRACE_SNIPPETS } from "./first-trace-snippet";
import { renderWelcomeEmail } from "@/lib/email-templates";

const read = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8");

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

  it("sends Vercel AI SDK users to its own guide and tells TypeScript LangGraph users to drop init(), in the code and the API key prompt", () => {
    for (const text of [SNIPPETS.typescript.code, codingAgentPrompt("k", "eu")]) {
      expect(text).toMatch(/Vercel AI SDK: (?:follow )?https:\/\/www\.uncoil\.dev\/integrations\/vercel-ai-sdk/);
      expect(text).toMatch(/LangGraph[^:\n]*: use its handler alone\. Leave out init\(\)/);
    }
    expect(frameworkSetup("vercel-ai-sdk")).toBeDefined();
  });

  it("points to the setup check command for each language while waiting for the first trace", () => {
    expect(SNIPPETS.python.doctor).toBe("uncoil doctor");
    expect(SNIPPETS.typescript.doctor).toBe("npx @uncoil.dev/sdk doctor");
  });

  it("gives the same code in the guide, the empty Tracing page, the setup page, the welcome email and the in-app docs", () => {
    const email = renderWelcomeEmail({ origin: "https://www.uncoil.dev" });
    const docs = read("src/components/dashboard/docs-viewer.tsx");
    for (const lang of ["python", "typescript"] as const) {
      const { code } = SNIPPETS[lang];
      expect(FIRST_TRACE_SNIPPETS[lang]).toBe(code);
      expect(SETUP_PAGE_SNIPPETS[lang].code).toBe(code);
      for (const line of code.split("\n")) expect(email.text).toContain(line.trim());
      expect(docs).toContain(`\${SETUP_SNIPPETS.${lang}.code}`);
    }
    expect(email.html).toContain("trace_agent");
    expect(email.html).toContain("traceAgent");
  });
});

describe("quickstart snippets match the published SDKs", () => {
  const tsIndex = read("packages/ts-sdk/src/index.ts");
  const pyInit = read("packages/python-sdk/src/uncoil/__init__.py");
  const tsPackage = JSON.parse(read("packages/ts-sdk/package.json")) as { name: string };

  it("installs the package names the SDKs publish", () => {
    expect(SNIPPETS.typescript.install).toBe(`npm install ${tsPackage.name}`);
    expect(SNIPPETS.typescript.doctor).toBe(`npx ${tsPackage.name} doctor`);
    expect(read("packages/python-sdk/pyproject.toml")).toMatch(new RegExp(`^name = "${SNIPPETS.python.install.replace("pip install ", "")}"$`, "m"));
  });

  it("only imports names the TypeScript SDK exports", () => {
    for (const code of [SNIPPETS.typescript.code, scoreSnippet("typescript", "p1")]) {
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
    const names = [...keyEnvLines("k", "eu").dotenv.matchAll(/^(\w+)=/gm)].map((match) => match[1]);
    expect(names).toEqual(["UNCOIL_API_KEY", "UNCOIL_REGION"]);
    for (const name of names) {
      expect(tsIndex + read("packages/ts-sdk/src/login.ts")).toContain(name);
      expect(pyInit).toContain(name);
    }
  });
});
