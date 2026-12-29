"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useQuery } from "convex/react";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { FirstTraceEmpty } from "./first-trace-empty";

const NINETY_DAYS_MS = 90 * 86_400_000;

/** Whether the project holds any trace, sample data included. A failed check counts as yes, so the page itself can say what is wrong. */
export async function holdsTraces(projectId: string) {
  const to = Date.now();
  const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/traces?from=${to - NINETY_DAYS_MS}&to=${to}&pageSize=1`, { cache: "no-store" });
  if (!response.ok) return true;
  return ((await response.json()) as { total?: number }).total !== 0;
}

/** What to show: the page unless the project never had a run, and then only once it is known to hold no traces either. */
export function gateView(neverRan: boolean, holds: boolean | null) {
  if (!neverRan || holds) return "page";
  return holds === null ? "checking" : "setup";
}

/**
 * Shows the setup prompt in place of a page until the project's first run, then the page by itself.
 * `sample` also offers sample data. `notice` stays above the prompt.
 */
export function FirstRunGate({ projectId, title, line, sample = false, notice, children }: {
  projectId: string;
  title: string;
  line: string;
  sample?: boolean;
  notice?: ReactNode;
  children: ReactNode;
}) {
  // Once a run is known the question is settled, so a busy project does not keep asking.
  const [hasRun, setHasRun] = useState(false);
  const setup = useQuery(api.agentRuns.getProjectOnboardingState, hasRun ? "skip" : { projectId: projectId as Id<"projects"> });
  if (setup?.hasReceivedFirstSpan && !hasRun) setHasRun(true);
  const neverRan = !hasRun && setup?.hasReceivedFirstSpan === false;

  // Sample data is stored without a run, so only the traces themselves can tell that it is there.
  const [holds, setHolds] = useState<boolean | null>(null);
  useEffect(() => {
    if (!neverRan) return;
    let cancelled = false;
    void holdsTraces(projectId).catch(() => true).then((value) => { if (!cancelled) setHolds(value); });
    return () => { cancelled = true; };
  }, [neverRan, projectId]);

  const view = gateView(neverRan, holds);
  if (view === "page") return <>{children}</>;
  if (view === "checking") return <div aria-busy="true" className="min-h-svh" />;
  return (
    <div className="flex min-h-svh flex-col">
      {notice ? <div className="mx-auto w-full max-w-[1120px] px-5 pt-5 empty:hidden lg:px-8">{notice}</div> : null}
      <FirstTraceEmpty projectId={projectId} title={title} line={line} onSampleLoaded={sample ? () => setHolds(true) : undefined} />
    </div>
  );
}
