type NodeFs = Pick<typeof import("fs"), "readFileSync">;
type NodePath = Pick<typeof import("path"), "resolve">;

/** Node's fs and path, loaded lazily so edge and Worker bundles never import them. Null where they do not exist. */
function nodeModules(): { fs: NodeFs; path: NodePath } | null {
  if (typeof process === "undefined" || !process.versions?.node || typeof process.getBuiltinModule !== "function") return null;
  const fs = process.getBuiltinModule("node:fs");
  const path = process.getBuiltinModule("node:path");
  return fs && path ? { fs, path } : null;
}

/** Returns the UNCOIL_* values found in env files. The first file that sets a name wins; empty values are skipped. */
export function readUncoilEnvFiles(cwd: string, files = [".env.local", ".env"]): Record<string, string> {
  const node = nodeModules();
  const found: Record<string, string> = {};
  if (!node) return found;
  const { fs, path } = node;
  for (const file of files) {
    let text: string;
    try { text = fs.readFileSync(path.resolve(cwd, file), "utf8"); } catch { continue; }
    for (const line of text.split(/\r?\n/)) {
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
