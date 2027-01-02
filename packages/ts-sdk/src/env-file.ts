import { turnsContentOff } from "./privacy";

type NodeFs = Pick<typeof import("fs"), "readFileSync" | "statSync" | "existsSync">;
type NodePath = Pick<typeof import("path"), "resolve">;

/** Node's fs and path, loaded lazily so edge and Worker bundles never import them. Null where they do not exist. */
function nodeModules(): { fs: NodeFs; path: NodePath } | null {
  if (typeof process === "undefined" || !process.versions?.node || typeof process.getBuiltinModule !== "function") return null;
  const fs = process.getBuiltinModule("node:fs");
  const path = process.getBuiltinModule("node:path");
  return fs && path ? { fs, path } : null;
}

/** The text of an env file and the encoding to write it back in. Reads UTF-16 (PowerShell's `>`) and byte order marks (Notepad) too. */
export function decodeEnvFile(raw: Buffer): { text: string; encoding: "utf8" | "latin1" } {
  if (raw[0] === 0xff && raw[1] === 0xfe) return { text: new TextDecoder("utf-16le").decode(raw), encoding: "utf8" };
  if (raw[0] === 0xfe && raw[1] === 0xff) return { text: new TextDecoder("utf-16be").decode(raw), encoding: "utf8" };
  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(raw), encoding: "utf8" };
  } catch {
    // Some older encoding. Latin-1 maps every byte to itself, so the key can be read and the other lines are written back unchanged.
    return { text: raw.toString("latin1"), encoding: "latin1" };
  }
}

/** Names the folder the env files are read from, and one saved there under a name that is not read. */
export function whereEnvWasLookedFor(cwd: string | undefined): string {
  const node = nodeModules();
  if (!node && typeof process !== "undefined" && process.versions?.node) return ` Node ${process.versions.node} cannot read .env files for the SDK: use Node 20.16, 22.3 or later, or set UNCOIL_API_KEY in the environment.`;
  if (!node || !cwd) return "";
  const misnamed = [".env.local.txt", "env.local.txt", ".env.txt", "env.txt"].find((name) => {
    try { return node.fs.existsSync(node.path.resolve(cwd, name)); } catch { return false; } // Node's permission mode throws here
  });
  return ` Looked for .env.local and .env in ${cwd}.${misnamed ? ` Found ${misnamed} there: rename it to ${misnamed.includes("local") ? ".env.local" : ".env"}.` : ""}`;
}

/** Names an environment variable that holds an Uncoil key while UNCOIL_API_KEY is empty. Never shows the key itself. */
export function keyUnderAnotherName(): string {
  if (typeof process === "undefined") return "";
  let names: string[] = [];
  try {
    names = Object.entries(process.env ?? {}).filter(([, value]) => /^[a-z]+_sk_live_(?:(?:eu|us)_)?[0-9a-f]{32}$/.test(value?.trim() ?? "")).map(([name]) => name);
  } catch { /* Deno refuses to list the environment without permission for all of it */ }
  const name = names.find((n) => n !== "UNCOIL_API_KEY");
  return name ? ` ${name} looks like it holds an Uncoil key, but only UNCOIL_API_KEY is read: rename it to UNCOIL_API_KEY.` : "";
}

/** True for a key copied from a page that shows it shortened, with dots or stars in place of its middle. */
export function isMaskedKey(key: string): boolean {
  return /[^\x21-\x7e]|\*|\.\.\./.test(key);
}

export const ODD_KEY_FIX = "Check that no other service's key was pasted by mistake. To get a new Uncoil key, run `npx \"@uncoil.dev/sdk\" login` in this folder, or make one on the API keys page of your dashboard.";

export const MASKED_KEY_FIX = "Pages show a saved key with dots or stars in its middle. Paste the full key; if you no longer have it, make a new one on the API keys page of your dashboard.";

/** Returns the UNCOIL_* values found in env files. The first file that sets a name wins; empty values are skipped. */
export function readUncoilEnvFiles(cwd: string, files = [".env.local", ".env"], skipPipes = false): Record<string, string> {
  const node = nodeModules();
  const found: Record<string, string> = {};
  if (!node) return found;
  const { fs, path } = node;
  for (const file of files) {
    let text: string;
    try {
      const target = path.resolve(cwd, file);
      if (skipPipes && !fs.statSync(target).isFile()) continue;
      text = decodeEnvFile(fs.readFileSync(target)).text.replace(/\0/g, "").replace(/^\u00ef\u00bb\u00bf/, ""); // a mark read as Latin-1
    } catch { continue; }
    const earlier = { ...found };
    for (const line of text.split(/\r\n|\r|\n/)) {
      const colon = /^\s*(?:export\s+)?(UNCOIL_CAPTURE_CONTENT)\s*:\s+(.*?)\s*$/.exec(line);
      const match = colon ?? /^\s*(?:export\s+)?(UNCOIL_[A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
      if (!match || earlier[match[1]]) continue;
      const value = match[2];
      const quoted = /^(["'])(.*?)\1(?:\s+#.*)?$/.exec(value);
      const parsed = quoted ? quoted[2] : value.replace(/\s+#.*$/, "");
      // When a file sets the same name twice, the first line counts, but a line that turns content off always does.
      // With a colon it is only read when it turns content off.
      if (colon && !turnsContentOff(match[1], parsed)) continue;
      if (parsed && (!found[match[1]] || turnsContentOff(match[1], parsed))) found[match[1]] = parsed;
    }
  }
  return found;
}

/**
 * Reads UNCOIL_* variables from env files into process.env without overriding values already set. Used by the CLI and by the
 * client before it reads its settings. Empty values count as unset. `onlyContentOff` copies just UNCOIL_CAPTURE_CONTENT, and only
 * when it turns content off; a pipe is then skipped, because reading one can wait for ever.
 */
export function loadUncoilEnv(cwd: string, files = [".env.local", ".env"], onlyContentOff = false) {
  for (const [name, value] of Object.entries(readUncoilEnvFiles(cwd, files, onlyContentOff))) {
    if (!process.env[name] && (!onlyContentOff || turnsContentOff(name, value))) process.env[name] = value;
  }
}
