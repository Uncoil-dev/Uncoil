import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const here = dirname(fileURLToPath(import.meta.url));
const sdkRoot = resolve(here, "..");
const repoRoot = resolve(sdkRoot, "../..");
const sdkEntry = join(sdkRoot, "src/index.ts");

// Diagnostics that come from a snippet being an excerpt (free variables, top-level await,
// third-party packages that are not installed), not from a drifted SDK call.
const EXCERPT_CODES = new Set([2304, 2307, 2686, 1375, 1378, 7006, 7016, 7031, 7034, 2580, 2584, 2552, 2451, 2393, 2300, 18046, 2571, 18004]);

export type Snippet = { file: string; line: number; code: string };

/** Pulls every ts/typescript code fence that imports the SDK out of a markdown or Markdoc file. */
export function extractSnippets(file: string, text: string): Snippet[] {
  const out: Snippet[] = [];
  const re = /^```(?:ts|typescript)[^\n]*\n([\s\S]*?)^```/gm;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (!m[1].includes("@uncoil.dev/sdk")) continue;
    out.push({ file, line: text.slice(0, m.index).split("\n").length, code: m[1] });
  }
  return out;
}

/** Type-checks snippets against the SDK source with the project's tsc and returns the drift errors. */
export function checkSnippets(snippets: Snippet[]): string[] {
  const dir = mkdtempSync(join(tmpdir(), "uncoil-snippets-"));
  try {
    snippets.forEach((s, i) => writeFileSync(join(dir, `snippet_${i}.ts`), `${s.code}\nexport {};\n`));
    writeFileSync(
      join(dir, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: {
          target: "ES2022",
          module: "ESNext",
          moduleResolution: "Bundler",
          strict: false,
          noEmit: true,
          skipLibCheck: true,
          types: ["node"],
          typeRoots: [join(sdkRoot, "node_modules/@types")],
          paths: { "@uncoil.dev/sdk": [sdkEntry] },
        },
        include: ["*.ts"],
      }),
    );
    const tsc = join(sdkRoot, "node_modules/typescript/bin/tsc");
    const res = spawnSync(process.execPath, [tsc, "-p", dir, "--pretty", "false"], { encoding: "utf8" });
    if (res.error) throw res.error;
    const errors: string[] = [];
    for (const line of (res.stdout + res.stderr).split("\n")) {
      const m = /snippet_(\d+)\.ts\((\d+),\d+\): error TS(\d+): (.*)/.exec(line);
      if (!m || EXCERPT_CODES.has(Number(m[3]))) continue;
      const s = snippets[Number(m[1])];
      errors.push(`${s.file}:${s.line + Number(m[2])} TS${m[3]} ${m[4]}`);
    }
    return errors;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function docFiles(): string[] {
  const files = [join(repoRoot, "README.md"), join(sdkRoot, "README.md")];
  const docs = join(repoRoot, "content/docs");
  if (existsSync(docs)) {
    for (const f of readdirSync(docs)) if (/\.(md|mdoc)$/.test(f)) files.push(join(docs, f));
  }
  return files.filter(existsSync);
}

describe("docs code snippets", () => {
  it("flags a snippet that uses an SDK export that does not exist", () => {
    const bad = "```ts\nimport { init, notARealExport } from \"@uncoil.dev/sdk\";\ninit();\n```\n";
    const errors = checkSnippets(extractSnippets("bad.md", bad));
    expect(errors.join("\n")).toMatch(/TS2305|TS2724/);
  });

  it("flags a snippet that passes the wrong argument type to an SDK function", () => {
    const bad = "```ts\nimport { init } from \"@uncoil.dev/sdk\";\ninit(42);\n```\n";
    expect(checkSnippets(extractSnippets("bad.md", bad))).not.toEqual([]);
  });

  it("README and docs snippets match the SDK exports", () => {
    const snippets = docFiles().flatMap((f) => extractSnippets(f.replace(`${repoRoot}/`, ""), readFileSync(f, "utf8")));
    expect(snippets.length).toBeGreaterThan(0);
    expect(checkSnippets(snippets)).toEqual([]);
  });
});
