/** Reads an environment variable, returning undefined on runtimes with no `process` global (Cloudflare Workers without Node compatibility, browsers). */
export function readEnv(name: string): string | undefined {
  return typeof process === "undefined" ? undefined : process.env?.[name];
}

/** The working directory, or undefined where the runtime has no filesystem to read env files from. */
export function workingDirectory(): string | undefined {
  return typeof process !== "undefined" && typeof process.cwd === "function" ? process.cwd() : undefined;
}
