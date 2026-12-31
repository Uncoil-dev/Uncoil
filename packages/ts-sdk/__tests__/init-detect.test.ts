import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { detectProject, formatProject, type ProjectInfo } from "../src/init/detect";
import { formatWrite, writeStarter } from "../src/init/write";

const dirs: string[] = [];
function project(files: Record<string, string | object>) {
  const dir = mkdtempSync(join(tmpdir(), "uncoil-detect-"));
  dirs.push(dir);
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), typeof content === "string" ? content : JSON.stringify(content));
  }
  return dir;
}
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

describe("init project detection", () => {
  it("finds a Next.js app with OpenAI on pnpm and points at a new instrumentation file under src", () => {
    const dir = project({
      "package.json": { dependencies: { next: "16.0.0", openai: "^7.0.0" }, devDependencies: { typescript: "^5" } },
      "pnpm-lock.yaml": "",
      "src/app/page.tsx": "",
    });
    const result = detectProject(dir);
    expect(result).toEqual({ ok: true, project: {
      language: "typescript", framework: "nextjs", packageManager: "pnpm", libraries: ["openai"],
      startupFile: "src/instrumentation.ts", startupFileExists: false,
    } });
    expect(result.ok && formatProject(result.project)).toBe("TypeScript · Next.js · pnpm · OpenAI · tracing goes in src/instrumentation.ts (new file)");
  });

  it("uses an existing Next.js instrumentation file", () => {
    const dir = project({ "package.json": { dependencies: { next: "16", "@anthropic-ai/sdk": "1" } }, "instrumentation.js": "" });
    const result = detectProject(dir);
    expect(result.ok && result.project).toMatchObject({ language: "javascript", libraries: ["anthropic"], startupFile: "instrumentation.js", startupFileExists: true });
  });

  it("finds a Vite app with the Vercel AI SDK on yarn", () => {
    const dir = project({ "package.json": { devDependencies: { vite: "7", typescript: "5" }, dependencies: { ai: "5" } }, "yarn.lock": "", "src/main.tsx": "" });
    const result = detectProject(dir);
    expect(result.ok && result.project).toMatchObject({ framework: "vite", packageManager: "yarn", libraries: ["vercel-ai"], startupFile: "src/main.tsx", startupFileExists: true });
  });

  it("finds a plain Node app with LangChain from package.json main, and the packageManager field wins over lockfiles", () => {
    const dir = project({
      "package.json": { main: "./server.js", packageManager: "bun@1.2.0", dependencies: { "@langchain/core": "1", openai: "7" } },
      "package-lock.json": "{}",
      "server.js": "",
    });
    const result = detectProject(dir);
    expect(result.ok && result.project).toMatchObject({ framework: "node", packageManager: "bun", libraries: ["openai", "langchain"], startupFile: "server.js" });
  });

  it("falls back to npm and src/index.ts, and says when no model library is installed", () => {
    const dir = project({ "package.json": { devDependencies: { typescript: "5" } } });
    const result = detectProject(dir);
    expect(result.ok && formatProject(result.project)).toBe("TypeScript · Node · npm · no model library found · tracing goes in src/index.ts (new file)");
  });

  it("reports a missing or broken package.json and never writes a file", () => {
    const empty = project({});
    expect(detectProject(empty)).toMatchObject({ ok: false, message: expect.stringContaining("No package.json") });
    expect(readdirSync(empty)).toEqual([]);
    expect(detectProject(project({ "package.json": "{nope" }))).toMatchObject({ ok: false, message: "package.json is not valid JSON." });
  });
});

describe("init --write", () => {
  function detected(files: Record<string, string | object>) {
    const dir = project(files);
    const result = detectProject(dir);
    if (!result.ok) throw new Error(result.message);
    return { dir, info: result.project as ProjectInfo };
  }

  it("adds an empty key line and a starter next to the startup file, then does nothing the second time", () => {
    const { dir, info } = detected({ "package.json": { dependencies: { next: "16.0.0" }, devDependencies: { typescript: "5" } }, "pnpm-lock.yaml": "", "src/app/page.tsx": "", ".env.local": "OTHER=1" });
    const first = writeStarter(dir, info);
    expect(first.written).toEqual([".env.local", join("src", "uncoil.ts")]);
    expect(readFileSync(join(dir, ".env.local"), "utf8")).toBe("OTHER=1\nUNCOIL_API_KEY=\n");
    expect(readFileSync(join(dir, "src/uncoil.ts"), "utf8")).toContain("new UncoilClient()");
    expect(first.next[0]).toBe('pnpm add "@uncoil.dev/sdk"');
    const second = writeStarter(dir, info);
    expect(second.written).toEqual([]);
    expect(readFileSync(join(dir, ".env.local"), "utf8")).toBe("OTHER=1\nUNCOIL_API_KEY=\n");
  });

  it.each([
    [{ next: "16.0.0", openai: "7" }, true],
    [{ next: "16.0.0" }, false],
    [{ openai: "7" }, false],
  ])("tells a Next.js app that calls a model to leave the packages unbundled (%o)", (dependencies, told) => {
    const { dir, info } = detected({ "package.json": { dependencies } });
    expect(formatWrite(writeStarter(dir, info), info).includes('serverExternalPackages: ["@uncoil.dev/sdk", "openai", "@anthropic-ai/sdk"]')).toBe(told);
  });

  it("never overwrites an existing key or starter file", () => {
    const { dir, info } = detected({ "package.json": { main: "index.js" }, "index.js": "", ".env.local": "UNCOIL_API_KEY=uncoil_sk_live_secret\n", "uncoil.js": "// mine" });
    const result = writeStarter(dir, info);
    expect(result.written).toEqual([]);
    expect(readFileSync(join(dir, ".env.local"), "utf8")).toBe("UNCOIL_API_KEY=uncoil_sk_live_secret\n");
    expect(readFileSync(join(dir, "uncoil.js"), "utf8")).toBe("// mine");
    expect(JSON.stringify(result)).not.toContain("secret");
  });

  it("writes CommonJS for a plain JavaScript project without type module", () => {
    const { dir, info } = detected({ "package.json": { main: "index.js" }, "index.js": "" });
    writeStarter(dir, info);
    const source = readFileSync(join(dir, "uncoil.js"), "utf8");
    expect(source).toContain('require("@uncoil.dev/sdk")');
    expect(source).toContain("module.exports");
  });
});
