"use client";

import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";

async function call(projectId: string, method: "POST" | "DELETE") {
  const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/sample-data`, { method });
  if (response.ok) return null;
  const body = (await response.json().catch(() => null)) as { error?: string } | null;
  return body?.error ?? "Something went wrong. Try again.";
}

function useSampleAction(projectId: string, method: "POST" | "DELETE", onDone: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async () => {
    setBusy(true);
    setError(null);
    const problem = await call(projectId, method).catch(() => "Something went wrong. Try again.");
    setBusy(false);
    if (problem) setError(problem);
    else onDone();
  };
  return { busy, error, run };
}

/** Fills an empty project with clearly labelled sample runs so the dashboard shows something before the first real trace. */
export function LoadSampleDataButton({ projectId, onDone }: { projectId: string; onDone: () => void }) {
  const updateProgress = useMutation(api.projects.updateOnboardingProgress);
  const { busy, error, run } = useSampleAction(projectId, "POST", () => {
    // They chose to look around first, so the dashboard opens on the sample runs and not on the setup guide.
    void updateProgress({ projectId: projectId as Id<"projects">, dismissed: true }).catch(() => undefined);
    onDone();
  });
  return (
    <div className="mt-4 flex flex-wrap items-center gap-3">
      <button type="button" onClick={run} disabled={busy} className="inline-flex h-10 items-center border border-[#262C35] px-5 font-mono text-[11px] uppercase tracking-[0.1em] text-[#E6E9EE] transition-colors hover:border-[#f4d44d] disabled:opacity-50">
        {busy ? "Loading sample data" : "Load sample data"}
      </button>
      <span className="font-mono text-[11px] text-[#8B93A1]">Failures, retries and cost spikes. Marked as sample, removed in one click.</span>
      {error ? <p role="alert" className="w-full font-mono text-[11px] text-[#FF8A8A]">{error}</p> : null}
    </div>
  );
}

/** Shown above the list while sample runs are in the project. */
export function SampleDataBanner({ projectId, onDone }: { projectId: string; onDone: () => void }) {
  const { busy, error, run } = useSampleAction(projectId, "DELETE", onDone);
  return (
    <div className="mx-4 mt-3 flex flex-wrap items-center justify-between gap-3 border border-[#f4d44d] bg-[#f4d44d]/10 px-4 py-2.5" data-testid="sample-data-banner">
      <p className="font-mono text-[11px] text-[#E6E9EE]">You are looking at sample data. It is not from your agent and does not count toward your plan.</p>
      <button type="button" onClick={run} disabled={busy} className="font-mono text-[11px] uppercase tracking-[0.1em] text-[#f4d44d] underline-offset-4 hover:underline disabled:opacity-50">{busy ? "Removing" : "Remove sample data"}</button>
      {error ? <p role="alert" className="w-full font-mono text-[11px] text-[#FF8A8A]">{error}</p> : null}
    </div>
  );
}
