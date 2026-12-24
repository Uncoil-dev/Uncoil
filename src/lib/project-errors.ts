import { ConvexError } from "convex/values";
import { isRawServerMessage } from "./auth-errors.ts";

export type ProjectCreateFailure = { code: string; message: string; hint?: { href: string; label: string } };

const PLANS_HINT = { href: "/pricing", label: "See plans" };

/** Reads the plain-language message and code (plus a pricing hint for project_limit) from a failed project creation. */
export function projectCreateError(err: unknown, fallback = "Project creation failed."): ProjectCreateFailure {
  if (err instanceof ConvexError) {
    const data = err.data as { code?: string; message?: string } | string;
    if (typeof data === "string") return { code: "", message: data };
    const code = data.code ?? "";
    const result = { code, message: data.message ?? fallback };
    return code === "project_limit" ? { ...result, hint: PLANS_HINT } : result;
  }
  const message = err instanceof Error ? err.message : "";
  return { code: "", message: message && !isRawServerMessage(message) ? message : fallback };
}

/** The same link for a refused invitation, whose message comes from memberLimitMessage in plan-limits.ts. */
export function memberLimitHint(message: string): ProjectCreateFailure["hint"] {
  return /^Your plan allows \d+ members?\./.test(message) ? PLANS_HINT : undefined;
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
