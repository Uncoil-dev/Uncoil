import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { keyEnvLines } from "@/lib/quickstart-env";
import { scoreSnippet } from "@/lib/score-snippets";
import { SNIPPETS } from "./quickstart-guide";
import { SNIPPETS as SETUP_PAGE_SNIPPETS } from "./configure-tracing";
import { FIRST_TRACE_SNIPPETS } from "./first-trace-snippet";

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
    expect(code).toContain('import { init } from "@uncoil.dev/sdk";');
    expect(code).toMatch(/^const tracing = init\(\);/m);
    expect(code).toContain("await tracing.ready;");
    expect(code).toMatch(/^main\(\);/m);
    expect(code).not.toContain("What is Uncoil?");
  });

  it("links Python users to the Python guide and TypeScript users to the TypeScript quickstart for recording their own steps", () => {
    expect(SNIPPETS.python.code).toContain("https://www.uncoil.dev/docs/python");
    expect(SNIPPETS.python.code).not.toContain("/docs/quickstart");
    expect(SNIPPETS.typescript.code).toContain("https://www.uncoil.dev/docs/quickstart");
  });

  it("points to the setup check command for each language while waiting for the first trace", () => {
    expect(SNIPPETS.python.doctor).toBe("uncoil doctor");
    expect(SNIPPETS.typescript.doctor).toBe("npx @uncoil.dev/sdk doctor");
  });

  it("waits for TypeScript instrumentation to finish on the setup page too, so the first model call is traced", () => {
    expect(SETUP_PAGE_SNIPPETS.typescript.code).toContain("await init().ready;");
  });
});

describe("Claude Agent SDK, which init() cannot see", () => {
  it.each([
    ["python", "uncoil.claude_agent_tracer("],
    ["typescript", "new UncoilClaudeAgent("],
  ] as const)("gets its own working %s code wherever a setup snippet calls init()", (lang, tracer) => {
    for (const code of [SNIPPETS[lang].code, SETUP_PAGE_SNIPPETS[lang].code, FIRST_TRACE_SNIPPETS[lang]]) {
      expect(code).toContain("Claude Agent SDK: init() does not see it. Use this instead:");
      expect(code).toContain(tracer);
      expect(code).toContain("tracer.hooks()");
      expect(code).toContain("tracer.watch(run");
    }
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
