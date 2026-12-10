"use client";

import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { KEEP_DAYS, isKept, keepLabel } from "@/lib/retention";

/**
 * Keeps this run for KEEP_DAYS past the plan's history window, or lets it go again. When the plan's
 * cap is reached the button says so instead of failing silently.
 */
export function KeepRunButton({ projectId, runId, className }: { projectId: string; runId: string; className: string }) {
  const run = useQuery(api.agentRuns.getByRunIdForViewer, { projectId: projectId as Id<"projects">, runId });
  const keepRun = useMutation(api.keptRuns.keepRun);
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  // Read once when the panel opens; a keep lasts days, so the label never needs a ticking clock.
  const [now] = useState(() => Date.now());
  if (!run) return null;
  const kept = isKept(run, now);

  async function toggle() {
    setPending(true);
    setProblem(null);
    try {
      await keepRun({ projectId: projectId as Id<"projects">, runId, keep: !kept });
    } catch (error) {
      const data = error instanceof ConvexError ? (error.data as { message?: unknown }) : null;
      setProblem(typeof data?.message === "string" ? data.message : "Could not keep this run. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <button type="button" aria-pressed={kept} onClick={() => void toggle()} disabled={pending}
        title={kept ? "Kept past your history window. Click to let it go." : `Keep this run for ${KEEP_DAYS} days, past your plan's history window`}
        className={`${className} ${kept ? "border-[#F4D44D] text-[#F4D44D]" : ""} disabled:opacity-40`}>{keepLabel(run, now)}</button>
      {problem ? <span role="alert" className="text-xs text-[#FF8A8A]">{problem}</span> : null}
    </>
  );
}
