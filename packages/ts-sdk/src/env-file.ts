type NodeFs = Pick<typeof import("fs"), "readFileSync" | "existsSync">;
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
  if (!node || !cwd) return "";
  const misnamed = [".env.txt", "env.txt"].find((name) => {
    try { return node.fs.existsSync(node.path.resolve(cwd, name)); } catch { return false; } // Node's permission mode throws here
  });
  return ` Looked for .env.local and .env in ${cwd}.${misnamed ? ` Found ${misnamed} there: rename it to .env.` : ""}`;
}

/** True for a key copied from a page that shows it shortened, with dots or stars in place of its middle. */
export function isMaskedKey(key: string): boolean {
  return /[^\x21-\x7e]|\*|\.\.\./.test(key);
}

export const MASKED_KEY_FIX = "Pages show a saved key with dots or stars in its middle. Paste the full key; if you no longer have it, make a new one on the API keys page of your dashboard.";

/** Returns the UNCOIL_* values found in env files. The first file that sets a name wins; empty values are skipped. */
export function readUncoilEnvFiles(cwd: string, files = [".env.local", ".env"]): Record<string, string> {
  const node = nodeModules();
  const found: Record<string, string> = {};
  if (!node) return found;
  const { fs, path } = node;
  for (const file of files) {
    let text: string;
    try { text = decodeEnvFile(fs.readFileSync(path.resolve(cwd, file))).text.replace(/\0/g, ""); } catch { continue; }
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

/** Reads UNCOIL_* variables from env files into process.env without overriding values already set. Used by the CLI and by the client when no key is set. Empty values count as unset. */
export function loadUncoilEnv(cwd: string, files = [".env.local", ".env"]) {
  for (const [name, value] of Object.entries(readUncoilEnvFiles(cwd, files))) {
    if (!process.env[name]) process.env[name] = value;
  }
}
