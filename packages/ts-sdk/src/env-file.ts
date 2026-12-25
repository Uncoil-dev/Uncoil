import { turnsContentOff } from "./privacy";

type NodeFs = Pick<typeof import("fs"), "readFileSync" | "statSync">;
type NodePath = Pick<typeof import("path"), "resolve">;

/** Node's fs and path, loaded lazily so edge and Worker bundles never import them. Null where they do not exist. */
function nodeModules(): { fs: NodeFs; path: NodePath } | null {
  if (typeof process === "undefined" || !process.versions?.node || typeof process.getBuiltinModule !== "function") return null;
  const fs = process.getBuiltinModule("node:fs");
  const path = process.getBuiltinModule("node:path");
  return fs && path ? { fs, path } : null;
}

/** The text of an env file, also one saved as UTF-16 (PowerShell's `>`), with a byte order mark (Notepad) or in an older encoding. */
function decodeEnvFile(raw: Buffer): { text: string } {
  if (raw[0] === 0xff && raw[1] === 0xfe) return { text: new TextDecoder("utf-16le").decode(raw) };
  if (raw[0] === 0xfe && raw[1] === 0xff) return { text: new TextDecoder("utf-16be").decode(raw) };
  // A byte that is not UTF-8 only changes its own character.
  return { text: raw.toString("utf8") };
}

/** Returns the UNCOIL_* values found in env files. The first file that sets a name wins; empty values are skipped. */
function readUncoilEnvFiles(cwd: string, files = [".env.local", ".env"], skipPipes = false): Record<string, string> {
  const node = nodeModules();
  const found: Record<string, string> = {};
  if (!node) return found;
  const { fs, path } = node;
  for (const file of files) {
    let text: string;
    try {
      const target = path.resolve(cwd, file);
      if (skipPipes && !fs.statSync(target).isFile()) continue;
      text = decodeEnvFile(fs.readFileSync(target)).text.replace(/\0/g, "");
    } catch { continue; }
    for (const line of text.split(/\r\n|\r|\n/)) {
      const match = /^\s*(?:export\s+)?(UNCOIL_[A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
      if (!match || found[match[1]]) continue;
      const value = match[2];
      const quoted = /^(["'])(.*?)\1(?:\s+#.*)?$/.exec(value);
      const parsed = quoted ? quoted[2] : value.replace(/\s+#.*$/, "");
      if (parsed) found[match[1]] = parsed;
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
