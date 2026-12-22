import { ConvexError } from "convex/values";

/** The answer (202) to feedback for a run that is not stored yet. */
export const FEEDBACK_WAITING = {
  ok: true,
  status: "waiting_for_run",
  message: "This run is not stored yet. The feedback is attached when it arrives, and dropped if it does not arrive within a day.",
} as const;

/** The status and text of a refusal that recordApiFeedback explains, or null for any other failure. */
export function feedbackRefusal(error: unknown): { status: number; message: string } | null {
  if (!(error instanceof ConvexError)) return null;
  const { status, message } = (error.data ?? {}) as { status?: unknown; message?: unknown };
  return typeof status === "number" && typeof message === "string" ? { status, message } : null;
}

/** Runs `save` again when Convex gave up because other calls kept changing the same rows, which a burst of feedback can cause. */
export async function withConflictRetry<T>(save: () => Promise<T>, retries = 3): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await save();
    } catch (error) {
      if (attempt >= retries || !(error instanceof Error) || !error.message.includes("OptimisticConcurrencyControlFailure")) throw error;
      await new Promise((resolve) => setTimeout(resolve, (attempt + 1) * 50 * (1 + Math.random())));
    }
  }
}
