export type Framework = "nextjs" | "vite" | "node";
export type PackageManager = "npm" | "pnpm" | "yarn" | "bun";
export type ModelLibrary = "openai" | "anthropic" | "vercel-ai" | "langchain";
export interface ProjectInfo {
    language: "typescript" | "javascript";
    framework: Framework;
    packageManager: PackageManager;
    libraries: ModelLibrary[];
    /** Path relative to the project folder where tracing should start. */
    startupFile: string;
    /** False when the startup file still has to be created (e.g. a Next.js instrumentation file). */
    startupFileExists: boolean;
}
export type DetectResult = {
    ok: true;
    project: ProjectInfo;
} | {
    ok: false;
    message: string;
};
/** Reads package.json and a few well-known files in `dir`. Never writes anything. */
export declare function detectProject(dir: string): DetectResult;
/** One line, e.g. "TypeScript · Next.js · pnpm · OpenAI · tracing goes in instrumentation.ts (new file)". */
export declare function formatProject(project: ProjectInfo): string;
