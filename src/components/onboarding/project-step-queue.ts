import type { ConvexAuthReadiness } from "@/hooks/use-convex-auth-readiness";

export type QueuedSubmitAction = "none" | "wait" | "run" | "fail";

/** Decides what to do with a submit that was held back while the workspace session was loading. */
export function queuedSubmitAction(queued: boolean, status: ConvexAuthReadiness["status"]): QueuedSubmitAction {
  if (!queued) return "none";
  if (status === "loading") return "wait";
  return status === "authenticated" ? "run" : "fail";
}

export function verificationSentMessage(email: string): string {
  return `Sent to ${email}. Check your inbox, then try again.`;
}
