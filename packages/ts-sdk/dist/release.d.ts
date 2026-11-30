/** Deploy platform -> environment variable holding the commit being deployed. */
export declare const PLATFORM_RELEASE_VARIABLES: Record<string, string>;
export declare const GIT_TIMEOUT_MS = 200;
export type ExecFileSync = (file: string, args: string[], options: Record<string, unknown>) => string | Buffer;
/** Short HEAD of the current checkout, or undefined. Never throws. */
export declare function lookupGitRelease(exec?: ExecFileSync | null): string | undefined;
/** The git lookup runs at most once per process. */
export declare function localGitRelease(exec?: ExecFileSync | null): string | undefined;
export declare function resetGitReleaseCache(): void;
/** Explicit value, then UNCOIL_RELEASE (and its legacy name), then platform commit variables, then local git. */
export declare function resolveRelease(explicit?: string, env?: Record<string, string | undefined>, git?: () => string | undefined): string | undefined;
