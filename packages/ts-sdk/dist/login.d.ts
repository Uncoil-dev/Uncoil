import { type KeyObject } from "crypto";
import { type UncoilRegion } from "./index";
export interface LoginOptions {
    region?: UncoilRegion;
    host?: string;
    /** Create a project with this name instead of picking one in the browser. */
    newProject?: string;
    /** Do not try to open a browser; only print the address and code. */
    browser?: boolean;
    envFile?: string;
    cwd?: string;
    /** Print machine-readable lines instead of text. */
    json?: boolean;
    /** Test hooks. */
    out?: (line: string) => void;
    sleep?: (ms: number) => Promise<void>;
    open?: (url: string) => void;
    now?: () => number;
}
export interface LoginResult {
    ok: boolean;
    message: string;
    projectId?: string;
    projectName?: string;
    envFile?: string;
}
/** Sets or replaces variables in an env file's text and keeps every other line, and the file's line endings, as they were. */
export declare function upsertEnv(content: string, vars: Record<string, string | undefined>): string;
/** True when .gitignore text already keeps this file out of git. */
export declare function gitignoreCovers(content: string, fileName: string): boolean;
/** Reads UNCOIL_* variables from env files into process.env without overriding values already set. Used by the CLI and by the client when no key is set. Empty values count as unset. */
export declare function loadUncoilEnv(cwd: string, files?: string[]): void;
/** Adds the env file to .gitignore when this is a git repo that would otherwise commit the key. Returns true if it changed the file. */
export declare function ensureGitignored(dir: string, envFile: string): boolean;
export declare function decryptKey(privateKey: KeyObject, encrypted: string): string;
/** Browser sign-in for the terminal. Never prints or logs the key; it is written only to the env file. */
export declare function runLogin(options?: LoginOptions): Promise<LoginResult>;
