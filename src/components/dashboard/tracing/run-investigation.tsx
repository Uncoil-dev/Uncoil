"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "convex/react";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { copyText } from "@/lib/clipboard";
import { investigateRun, type CheckResults, type InvestigationSpan, type RunInvestigation } from "@/lib/run-investigation";
import { checkResultsFrom } from "@/lib/run-verdict";
import { contentNotRecorded, runRunning } from "./format";
import { failedChecksFor, useFeedback, type FeedbackState } from "./feedback";

type PanelSpan = Omit<InvestigationSpan, "contentRecorded">;
type RunSummary = { traceName?: string; errorCount?: number; recovered?: number | boolean | string; running?: number | boolean | string; status?: string; ok?: boolean } | undefined;
type Props = { runId: string; summary: RunSummary; spans: PanelSpan[]; className?: string };

const recoveredFlag = (value: RunSummary) => value?.recovered === true || value?.recovered === "true" || Number(value?.recovered) > 0;
const FAILED_STATUS = /^(?:failed|failure|error|errored|timeout|timed_out)$/;
const DONE_STATUS = /^(?:completed|complete|success|succeeded|ok)$/;

/** Cheap gate on the list summary alone: errors, a failed status, or a run not marked ok. Healthy runs never reach the queries. */
export function mayNeedInvestigation(summary: RunSummary) {
  if (Number(summary?.errorCount) > 0) return true;
  const status = (summary?.status ?? "").trim().toLowerCase();
  if (FAILED_STATUS.test(status)) return true;
  return summary?.ok !== true && !DONE_STATUS.test(status);
}

function useInvestigation(runId: string, summary: RunSummary, spans: PanelSpan[], checks: CheckResults, stored?: { status?: string; errorCount?: number } | null) {
  return useMemo(() => {
    // OpenTelemetry runs are stored as failed at their first failed step; the list knows when one is still going.
    const status = summary && runRunning(summary) ? "running" : stored?.status ?? summary?.status;
    // Advice needs a stored failed status or a failed check; until one is known nothing is derived from the steps.
    const failedCheck = typeof checks === "object" && checks.failed.length > 0;
    if (!failedCheck && !FAILED_STATUS.test((status ?? "").trim().toLowerCase())) return null;
    return investigateRun({
      summary: { runId, traceName: summary?.traceName, errorCount: Number(summary?.errorCount ?? stored?.errorCount ?? 0), recovered: recoveredFlag(summary), status },
      spans: spans.map((span) => ({ ...span, contentRecorded: !contentNotRecorded(span.metadata) })),
      checks,
    });
  }, [runId, summary, spans, checks, stored]);
}

type CheckFeedback = Pick<FeedbackState, "failedChecks" | "allFailedChecks" | "checksIncomplete" | "passedChecks" | "checksLoaded">;

/** True when the stored check data already shows a failed check, or older results were not read, for this run. */
export function checkDataNeedsInvestigation(feedback: CheckFeedback | undefined, runId: string) {
  if (!feedback) return false;
  return failedChecksFor(feedback, runId).length > 0 || feedback.checksIncomplete?.[runId] === true;
}

/**
 * Signed-in projects: reads the stored run status and the run's latest check results, but only for a run that could need the panel.
 * The list passes the check data it already reads as `feedback`, so a completed run with a failed check opens the panel
 * without any extra query. A healthy run with no failed check and no error never subscribes.
 */
export function RunInvestigationPanel({ projectId, feedback, ...props }: Props & { projectId: string; feedback?: CheckFeedback }) {
  if (feedback) {
    return mayNeedInvestigation(props.summary) || checkDataNeedsInvestigation(feedback, props.runId)
      ? <StoredInvestigation projectId={projectId} feedback={feedback} {...props} /> : null;
  }
  return mayNeedInvestigation(props.summary) ? <OwnFeedbackInvestigation projectId={projectId} {...props} /> : null;
}

function OwnFeedbackInvestigation({ projectId, ...props }: Props & { projectId: string }) {
  const runIds = useMemo(() => [props.runId], [props.runId]);
  const feedback = useFeedback(projectId, runIds, true);
  return <StoredInvestigation projectId={projectId} feedback={feedback} {...props} />;
}

function StoredInvestigation({ projectId, feedback, ...props }: Props & { projectId: string; feedback: CheckFeedback }) {
  const stored = useQuery(api.agentRuns.getByRunIdForViewer, { projectId: projectId as Id<"projects">, runId: props.runId }) as unknown as { status?: string; errorCount?: number } | null | undefined;
  const failedCheck = feedback.failedChecks[props.runId];
  const allFailed = feedback.allFailedChecks?.[props.runId];
  const incomplete = feedback.checksIncomplete?.[props.runId] === true;
  const passed = feedback.passedChecks[props.runId];
  const checks = useMemo<CheckResults>(() => feedback.checksLoaded ? checkResultsFrom({ allFailed, failed: failedCheck, passed, incomplete }) : "loading", [feedback.checksLoaded, allFailed, failedCheck, passed, incomplete]);
  const investigation = useInvestigation(props.runId, props.summary, props.spans, checks, stored);
  return investigation ? <RunInvestigationBox investigation={investigation} className={props.className} /> : null;
}

/** The public demo has no database, so it decides from the list row and the steps alone. */
export function StaticRunInvestigation(props: Props) {
  const investigation = useInvestigation(props.runId, props.summary, props.spans, "unavailable");
  return investigation ? <RunInvestigationBox investigation={investigation} className={props.className} /> : null;
}

/** Run-level advice for a failed run with no failed step, or for a failed check on any run. The copy button hands over the same sections as one prompt. */
export function RunInvestigationBox({ investigation, className = "" }: { investigation: RunInvestigation; className?: string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const label = "font-mono text-[10px] uppercase tracking-wide text-[#F4D44D]";
  return (
    <section aria-label="Run investigation" className={`rounded-lg border border-[#F4D44D] bg-[#15140E] p-3 text-sm ${className}`}>
      <h3 className={label}>{investigation.heading}</h3>
      <p className="mt-0.5 text-[#C9CED6]">{investigation.intro}</p>
      {investigation.sections.filter((section) => section.items.length).map((section) => (
        <div key={section.title} className="mt-3">
          <h4 className={label}>{section.title}</h4>
          <ul className="mt-1 flex list-disc flex-col gap-1 pl-4 text-[#E8E6DF] marker:text-[#6B6650]">
            {section.items.map((item, i) => <li key={i} className="break-words">{item}</li>)}
          </ul>
        </div>
      ))}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" title="Copies these sections as one prompt for a coding agent."
          onClick={() => void copyText(investigation.prompt).then((ok) => {
            if (!ok) return;
            setCopied(true);
            clearTimeout(timer.current);
            timer.current = setTimeout(() => setCopied(false), 1200);
          })}
          className="flex h-7 items-center rounded-md bg-[#F4D44D] px-2.5 text-xs font-semibold text-[#090909] hover:bg-[#fff4b5] max-sm:h-10">Copy investigation prompt</button>
        <span role="status" aria-live="polite" className="text-xs text-[#C9CED6]">{copied ? "Copied" : ""}</span>
      </div>
    </section>
  );
}
