import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { ensureGitignored } from "../login";
import type { PackageManager, ProjectInfo } from "./detect";

export interface WriteResult {
  /** Files created or changed, relative to the project folder. */
  written: string[];
  /** Files left alone because they already had what init would add. */
  skipped: string[];
  /** Exact commands to run next, in order. */
  next: string[];
}

const INSTALL: Record<PackageManager, string> = {
  npm: 'npm install "@uncoil.dev/sdk"',
  pnpm: 'pnpm add "@uncoil.dev/sdk"',
  yarn: 'yarn add "@uncoil.dev/sdk"',
  bun: 'bun add "@uncoil.dev/sdk"',
};

/** True when .env.local-style text already has a UNCOIL_API_KEY line, whatever its value. */
function hasKeyLine(text: string) {
  return /^\s*(?:export\s+)?UNCOIL_API_KEY\s*=/m.test(text);
}

function starterSource(project: ProjectInfo, commonJs: boolean) {
  const lines = commonJs
    ? ['const { init, UncoilClient } = require("@uncoil.dev/sdk");', ""]
    : ['import { init, UncoilClient } from "@uncoil.dev/sdk";', ""];
  lines.push(
    "// Reads UNCOIL_API_KEY from the environment or .env.local. Import this file from server code only.",
    "const uncoil = new UncoilClient();",
    "// Traces every OpenAI and Anthropic call made after this point.",
    "const ready = init({ client: uncoil }).ready;",
    "",
    commonJs ? "module.exports = { uncoil, ready };" : "export { uncoil, ready };",
    "",
  );
  return lines.join("\n");
}

/**
 * Prepares a project for tracing without ever touching an existing key: adds an empty UNCOIL_API_KEY line to
 * .env.local only when none is there, and creates the starter file only when it is absent. Safe to run twice.
 */
export function writeStarter(dir: string, project: ProjectInfo): WriteResult {
  const written: string[] = [];
  const skipped: string[] = [];

  const envPath = join(dir, ".env.local");
  const existing = existsSync(envPath) ? readFileSync(envPath, "utf8") : "";
  if (hasKeyLine(existing)) skipped.push(".env.local");
  else {
    const gap = existing && !existing.endsWith("\n") ? "\n" : "";
    appendFileSync(envPath, `${gap}UNCOIL_API_KEY=\n`);
    ensureGitignored(dir, ".env.local");
    written.push(".env.local");
  }

  const ext = project.language === "typescript" ? "ts" : "js";
  const starter = join(dirname(project.startupFile), `uncoil.${ext}`);
  const starterPath = join(dir, starter);
  if (existsSync(starterPath)) skipped.push(starter);
  else {
    let type: unknown;
    try { type = (JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as { type?: unknown }).type; } catch { /* detectProject already read it */ }
    mkdirSync(dirname(starterPath), { recursive: true });
    writeFileSync(starterPath, starterSource(project, ext === "js" && type !== "module"));
    written.push(starter);
  }

  const next = [INSTALL[project.packageManager], "npx \"@uncoil.dev/sdk\" login", "npx \"@uncoil.dev/sdk\" doctor", "npx \"@uncoil.dev/sdk\" test-trace"];
  return { written, skipped, next };
}

export function formatWrite(result: WriteResult, project: ProjectInfo) {
  const lines = [
    ...result.written.map((f) => `Wrote ${f}`),
    ...result.skipped.map((f) => `Left ${f} as it was`),
    "",
    `Next: import ./uncoil once where tracing starts (${project.startupFile}), then run:`,
    ...result.next.map((c, i) => `  ${i + 1}. ${c}`),
    ...(project.framework === "nextjs" && project.libraries.some((name) => name === "openai" || name === "anthropic")
      ? ["", 'Next.js bundles your packages, which hides model calls from init(). Add this to next.config:', '  serverExternalPackages: ["@uncoil.dev/sdk", "openai", "@anthropic-ai/sdk"]']
      : []),
  ];
  return lines.join("\n");
}
