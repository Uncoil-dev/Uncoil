"use client";

import { useMemo } from "react";
import Link from "next/link";
import { useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { Id } from "../../../convex/_generated/dataModel";
import { formatCurrency, formatRelativeTime } from "@/lib/utils";
import { sessionTurnCosts } from "@/lib/cost-breakdown";
import { Skeleton } from "@/components/ui/skeleton";
import { rollUpSessionFeedback } from "@/lib/session-feedback";

export function SessionDetail({ projectId, sessionId }: { projectId: string; sessionId: string }) {
  const args = projectId ? { projectId: projectId as Id<"projects">, sessionId } : "skip" as const;
  const session = useQuery(api.sessions.getBySessionId, args);
  const runs = useQuery(api.sessions.getRecentRuns, args);
  const runIds = useMemo(() => (runs ?? []).map((run) => run.runId), [runs]);
  const counts = useQuery(api.evaluation.feedbackCounts, projectId && runIds.length ? { projectId: projectId as Id<"projects">, traceIds: runIds } : "skip");

  if (session === undefined || runs === undefined) return <Skeleton className="h-64 rounded-none" />;
  if (!session) return <div className="border border-border p-8 font-mono text-sm text-black/55">Session not found or unavailable.</div>;

  const turns = sessionTurnCosts(runs);
  const maxCost = Math.max(...turns.map((turn) => turn.costUsd), 0);
  // getRecentRuns returns newest first; the roll-up counts turns oldest first.
  const feedback = counts && rollUpSessionFeedback([...runs].reverse().map((run) => ({ runId: run.runId, ...(counts[run.runId] ?? { up: 0, down: 0 }) })));

  return (
    <div className="space-y-8">
      <section className="grid gap-px border border-border bg-border sm:grid-cols-2 lg:grid-cols-4">
        {[["Traces", session.traceCount], ["Spans", session.spanCount], ["Cost", formatCurrency(session.totalCostUsd)], ["Last seen", formatRelativeTime(session.lastSeenAt)]].map(([label, value]) => (
          <div key={String(label)} className="bg-background p-5"><div className="font-mono text-[10px] uppercase tracking-widest text-black/55">{label}</div><div className="mt-3 font-mono text-lg text-black">{value}</div></div>
        ))}
      </section>
      <section className="border border-border bg-muted/10 p-5">
        <div className="font-mono text-sm text-black">{session.sessionId}</div>
        <div className="mt-3 flex flex-wrap gap-3 font-mono text-xs text-black/55">
          {session.endUserId && <span>user:{session.endUserId}</span>}
          {session.environment && <span>env:{session.environment}</span>}
          {session.release && <span>release:{session.release}</span>}
          {session.tags.map((tag) => <span key={tag}>#{tag}</span>)}
        </div>
        {feedback && (feedback.up > 0 || feedback.down > 0) && (
          <div className="mt-3 font-mono text-xs text-black/70" data-testid="session-feedback">
            Feedback {feedback.net > 0 ? "+" : ""}{feedback.net} ({feedback.up} up, {feedback.down} down)
            {feedback.firstNegativeRunId && <> · first thumbs down{runs.length < 50 ? ` on turn ${feedback.firstNegativeTurn}` : ""}: <Link className="underline" href={`/dashboard/${projectId}/runs/${feedback.firstNegativeRunId}`}>open run</Link></>}
          </div>
        )}
      </section>
      {turns.length > 0 && (
        <section>
          <h2 className="mb-4 font-mono text-xs uppercase tracking-widest text-black/55">Cost per turn</h2>
          <table className="w-full border border-border font-mono text-xs">
            <thead><tr className="border-b border-border text-left uppercase tracking-widest text-black/55"><th className="p-3 font-normal">Turn</th><th className="p-3 font-normal">Run</th><th className="w-1/3 p-3 font-normal"><span className="sr-only">Share</span></th><th className="p-3 text-right font-normal">Cost</th><th className="p-3 text-right font-normal">Total</th></tr></thead>
            <tbody>
              {turns.map((turn) => (
                <tr key={turn.runId} className="border-b border-border last:border-0">
                  <td className="p-3 text-black">{turn.turn}</td>
                  <td className="max-w-0 truncate p-3 text-black/70">{turn.runId}</td>
                  <td className="p-3"><div className="h-2 bg-muted/30"><div className="h-2 bg-black" style={{ width: `${maxCost > 0 ? (turn.costUsd / maxCost) * 100 : 0}%` }} /></div></td>
                  <td className="p-3 text-right text-black">{formatCurrency(turn.costUsd)}</td>
                  <td className="p-3 text-right text-black/55">{formatCurrency(turn.cumulativeUsd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      <section>
        <h2 className="mb-4 font-mono text-xs uppercase tracking-widest text-black/55">Runs in session</h2>
        <div className="border border-border">
          {runs.length === 0 ? <div className="p-6 font-mono text-sm text-black/55">No runs linked yet.</div> : runs.map((run) => (
            <Link key={run._id} href={`/dashboard/${projectId}/runs/${run.runId}`} className="flex items-center justify-between gap-4 border-b border-border p-4 last:border-0 hover:bg-muted/20">
              <span className="font-mono text-sm text-black">{run.runId}</span>
              <span className="font-mono text-xs uppercase text-black/55">{run.status} · {formatCurrency(run.totalCostUsd)}</span>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
