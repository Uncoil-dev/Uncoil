/** Reads an environment variable, returning undefined on runtimes with no `process` global (Cloudflare Workers without Node compatibility, browsers). */
export declare function readEnv(name: string): string | undefined;
/** The working directory, or undefined where the runtime has no filesystem to read env files from. */
export declare function workingDirectory(): string | undefined;
