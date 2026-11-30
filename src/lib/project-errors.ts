import { ConvexError } from "convex/values";

/** Reads the plain-language message and code from a failed project creation. */
export function projectCreateError(err: unknown, fallback = "Project creation failed.") {
  if (err instanceof ConvexError) {
    const data = err.data as { code?: string; message?: string } | string;
    if (typeof data === "string") return { code: "", message: data };
    return { code: data.code ?? "", message: data.message ?? fallback };
  }
  return { code: "", message: err instanceof Error ? err.message : fallback };
}

/** Matches the limit the project settings enforce when renaming. */
export const MAX_PROJECT_NAME_LENGTH = 100;

/** Returns a plain-language problem with a project name, or an empty string when it is fine. */
export function projectNameError(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return "Enter a project name.";
  if (trimmed.length > MAX_PROJECT_NAME_LENGTH) {
    return `Project names must be ${MAX_PROJECT_NAME_LENGTH} characters or fewer.`;
  }
  return "";
}
