import { ConvexError } from "convex/values";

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
  return { code: "", message: err instanceof Error ? err.message : fallback };
}
