"use client";

import { useState } from "react";
import { suggestGroupFix, type GroupFix } from "@/lib/error-group-fix";
import type { FixCheck } from "@/lib/fix-check";
import { fixCohortLabel } from "@/lib/fix-cohort";
import { sanitizePromptLabel, sanitizePromptText } from "@/lib/prompt-sanitize";
import { compactNumber, formatTime, parseTime, relativeTime } from "./format";

export type ErrorGroup = {
  id: string; tool: string; errorType: string; message: string; sample: string;
  count: number; traces: number; recoveredTraces?: number; runningTraces?: number; users?: number; firstSeen: string; lastSeen: string; sampleRunId?: string; resolved?: boolean; cameBack?: boolean;
  firstRelease?: string; lastRelease?: string;
  /** Runs that failed this way since the group was resolved, against before; only on resolved or came-back groups. */
  fixCheck?: FixCheck;
};
export type ErrorGroups = { total: number; groups: ErrorGroup[] };

// Groups first seen within this window get a "New" tag, so fresh regressions stand out.
const NEW_GROUP_MS = 24 * 60 * 60 * 1000;

export function errorGroupLabel(group: Pick<ErrorGroup, "tool" | "errorType">) {
  return [group.tool, group.errorType].filter(Boolean).join(" · ") || "Error";
}

/** Similar errors (ids, emails, links, quoted values and numbers ignored) across every trace matching the filters, busiest first. Clicking one filters the list. */
/** The question sent to Ask AI for an example trace of a group. */
export function fixQuestion(group: Pick<ErrorGroup, "tool" | "errorType" | "message"> & Partial<Pick<ErrorGroup, "traces" | "recoveredTraces">>) {
  if (group.traces && group.traces === group.recoveredTraces) return "This run recovered. How did it recover and what extra time or cost did that add?";
  const what = [group.tool, group.errorType, group.message].filter(Boolean).join(": ").slice(0, 300);
  return `This trace is an example of a repeated error (${what}). What is the likely cause, and what should I change to fix it?`;
}

/** The open group that hit the most runs (ties go to more errors), with an example run to open; the answer to "why are runs failing?". */
export function topFailure(groups: ErrorGroup[]) {
  const failed = (group: ErrorGroup) => group.traces - (group.recoveredTraces ?? 0) - (group.runningTraces ?? 0);
  return groups.filter((group) => !group.resolved && group.sampleRunId && failed(group) > 0)
    .sort((a, b) => failed(b) - failed(a) || b.count - a.count)[0];
}

/** "7 of 20 failed runs hit search · RateLimitError: limit exceeded"; the total is left out when unknown. */
export function whyFailingAnswer(group: ErrorGroup, failedRuns: number) {
  if (group.recoveredTraces || group.runningTraces) {
    const rest = [group.recoveredTraces ? `${compactNumber(group.recoveredTraces)} recovered` : "", group.runningTraces ? `${compactNumber(group.runningTraces)} still running` : ""].filter(Boolean).join(", ");
    return `${compactNumber(group.traces)} runs hit ${errorGroupLabel(group)}. ${rest}.`;
  }
  const known = failedRuns > 0 && failedRuns >= group.traces;
  const share = known ? `${compactNumber(group.traces)} of ${compactNumber(failedRuns)}` : compactNumber(group.traces);
  return `${share} failed run${(known ? failedRuns : group.traces) === 1 ? "" : "s"} hit ${errorGroupLabel(group)}${group.message ? `: ${group.message.replace(/[.\s]+$/, "")}` : ""}`;
}

/** Text the Copy message button puts on the clipboard: the full sample error, or the grouped message when no sample was kept. */
export function groupCopyText(group: Pick<ErrorGroup, "sample" | "message">) {
  return sanitizePromptText(group.sample || group.message, 8000);
}

/** One line of text taken from an error, scrubbed of credentials before it is shown. */
const shown = (text: string) => sanitizePromptLabel(text, 300);

/** "Started in v1" and, when the latest sighting was in another release, "latest v2"; null without release data. */
export function releaseLabel(group: Pick<ErrorGroup, "firstRelease" | "lastRelease">) {
  if (!group.firstRelease) return null;
  return group.lastRelease && group.lastRelease !== group.firstRelease
    ? `Started in ${group.firstRelease} · latest ${group.lastRelease}`
    : `Started in ${group.firstRelease}`;
}

const FIX_TONE: Record<FixCheck["status"], string> = {
  fixed: "text-[#5BE3A0]", better: "text-[#F4D44D]", still_failing: "text-[#FF8A8A]", too_early: "text-[#8B93A1]", no_baseline: "text-[#8B93A1]",
  came_back: "text-[#FF8A8A]", weak_baseline: "text-[#8B93A1]", not_comparable: "text-[#8B93A1]", recovered: "text-[#5BE3A0]", error_gone: "text-[#F4D44D]",
};

const plural = (n: number, word: string) => `${compactNumber(n)} ${word}${n === 1 ? "" : "s"}`;

const savedElsewhere = (check: FixCheck) => (check.recoveredElsewhere ? ` A retry saved ${check.recoveredElsewhere === check.failedElsewhere ? "all" : compactNumber(check.recoveredElsewhere)} of those.` : "");
const elsewhere = (check: FixCheck) => (check.failedElsewhere ? ` ${plural(check.failedElsewhere, "run")} failed the same way in another setup.${savedElsewhere(check)}` : "");
const otherErrors = (check: FixCheck) => (check.otherErrorsAfter ? ` ${compactNumber(check.otherErrorsAfter)} failed at the same step with a different error.` : "");

const stillRunning = (check: FixCheck) => (check.runningAfter ? ` ${compactNumber(check.runningAfter)} ${check.runningAfter === 1 ? "run that hit it is" : "runs that hit it are"} still running.` : "");

/** Too few runs for a verdict: what has been seen since the fix, and what would settle it. */
function unprovenLine(check: FixCheck, since: string, before: string) {
  const latest = check.latestRunFailed ? " The latest run failed this way." : "";
  const saved = check.recoveredAfter ? ` A retry saved ${compactNumber(check.recoveredAfter)} of them.` : "";
  if (check.failedAfter) {
    return `Happened again · ${compactNumber(check.failedAfter)} of ${plural(check.runsAfter, "run")} since resolution ${since} failed the same way, previously ${before}.${saved}${latest}${otherErrors(check)}${stillRunning(check)} Too little seen to tell whether it happens less often.`;
  }
  if (check.runningAfter) {
    const ended = check.runsAfter ? ` None of the ${plural(check.runsAfter, "run")} that ended failed the same way.` : "";
    return `Error seen again since resolution ${since}.${stillRunning(check)}${ended}${otherErrors(check)} Previously ${before}. Check again when they end.`;
  }
  const quiet = (check.quietRunsBefore ?? 0) > 10 ? ` It had already stayed away for the last ${compactNumber(check.quietRunsBefore!)} runs before.` : "";
  const next = check.runsNeeded
    ? `Not proven yet: about ${plural(check.runsNeeded, "more clean run")} would show it is fixed.`
    : `It failed only ${check.failedBefore === 1 ? "once" : `${check.failedBefore} times`} in the earlier runs compared, so clean runs alone cannot rule out a rare error. Run the input that failed before to be sure.`;
  return `No repeat so far · ${plural(check.runsAfter, "run")} since resolution ${since}, none failed the same way, previously ${before}.${otherErrors(check)}${quiet} ${next}`;
}

export function fixCheckLine(check: FixCheck, clock: number) {
  const since = relativeTime(check.since, clock);
  const cohort = fixCohortLabel(check);
  if (check.status === "not_comparable") return `Cannot compare. The failing step names no trace and no tool or model, so no runs can be matched to it.${cohort ? ` ${cohort}` : ""}`;
  if (!check.runsBefore || check.status === "no_baseline") {
    return check.failedAfter || check.runningAfter || (check.failedElsewhere && check.status === "still_failing")
      ? `Error seen again since resolution ${since}.${stillRunning(check)} No comparable baseline.`
      : `Nothing to compare. This error did not happen in the stretch right before resolution ${since}, and has not since.`;
  }
  const setup = cohort ? ` ${cohort}` : "";
  const before = `${compactNumber(check.failedBefore)} of ${compactNumber(check.runsBefore)}`;
  if (!check.runsAfter && check.failedElsewhere && check.status === "still_failing") {
    return `Still failing · ${plural(check.failedElsewhere, "run")} since resolution ${since} failed the same way in another setup.${savedElsewhere(check)}${stillRunning(check)} Before: ${before} runs hit this error.${setup}`;
  }
  if (!check.runsAfter && check.runningAfter) return `${unprovenLine(check, since, before)}${elsewhere(check)}${setup}`;
  if (!check.runsAfter && check.runsWithoutStep) {
    return `Not tested yet · ${plural(check.runsWithoutStep, "run")} since resolution ${since}, but none reached the step that failed. Run the input that failed before, or check whether the step was removed or renamed. Before: ${before} runs hit this error.${elsewhere(check)}${setup}`;
  }
  if (!check.runsAfter) {
    return `Not tested yet · no runs since resolution ${since}. Run the input that failed before to check the fix. Before: ${before} runs hit this error.${elsewhere(check)}${setup}`;
  }
  if (check.status === "error_gone" && check.emptyStep) {
    const { toolName, failedBefore, emptyBefore, runsAfter, emptyAfter } = check.emptyStep;
    // Only a tool step is checked for going through later in the run; a model call is not.
    const blocked = check.cohort?.toolName ? " where the step that failed did not go through" : "";
    return `Error gone, check the cause · none of ${plural(check.runsAfter, "run")} since resolution ${since} failed the same way, previously ${before}. But ${shown(toolName)} still came back empty in ${compactNumber(emptyAfter)} of ${plural(runsAfter, "run")}${blocked}, as it did in ${compactNumber(emptyBefore)} of the ${compactNumber(failedBefore)} that failed. Open one of those runs to see whether it did what was asked.${setup}`;
  }
  const recent = check.recent ? ` Last ${check.recent.hours} hours: ${compactNumber(check.recent.failed)} of ${compactNumber(check.recent.runs)}.` : "";
  if (check.status === "too_early" || check.status === "weak_baseline") return `${unprovenLine(check, since, before)}${elsewhere(check)}${recent}${setup}`;
  const verdict = { fixed: "No recurrence observed", better: "Lower error rate", still_failing: "Still failing", came_back: check.returned ? "Came back after a clean stretch" : "Came back in the last day", recovered: "Runs recover", error_gone: "Error gone" }[check.status];
  const latest = check.latestRunFailed && check.status !== "still_failing" && check.status !== "came_back" && check.status !== "recovered" ? " The latest run failed this way." : "";
  const saved = check.recoveredAfter ? ` A retry saved ${check.recoveredAfter === check.failedAfter ? "every one" : compactNumber(check.recoveredAfter)} of the runs since, ${compactNumber(check.recoveredBefore ?? 0)} before.` : "";
  const returned = check.returned && check.cleanRunsAfter !== undefined && check.runsSinceReturn
    ? ` The first ${compactNumber(check.cleanRunsAfter)} runs were clean, then ${compactNumber(check.failedAfter)} of the next ${compactNumber(check.runsSinceReturn)} hit it.`
    : "";
  return `${verdict} · ${compactNumber(check.failedAfter)} of ${compactNumber(check.runsAfter)} runs in the checked setup hit this error since resolution ${since}, previously ${compactNumber(check.failedBefore)} of ${compactNumber(check.runsBefore)}.${saved}${returned}${latest}${stillRunning(check)}${elsewhere(check)}${otherErrors(check)}${recent}${cohort ? ` ${cohort}` : ""}`;
}
function CopyMessage({ text }: { text: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  async function copy() {
    try { await navigator.clipboard.writeText(text); setState("copied"); } catch { setState("failed"); }
    setTimeout(() => setState("idle"), 1500);
  }
  return (
    <button type="button" onClick={() => void copy()} className="mb-1.5 ml-2 rounded border border-[#262C35] px-2 py-0.5 text-[11px] text-[#C9CED6] hover:border-[#4A5260] max-sm:min-h-10">
      {state === "copied" ? "Copied" : state === "failed" ? "Copy failed" : "Copy message"}
    </button>
  );
}

function ResolveButton({ onResolve }: { onResolve: () => void | Promise<void> }) {
  const [state, setState] = useState<"idle" | "busy" | "failed">("idle");
  async function resolve() {
    setState("busy");
    try { await onResolve(); setState("idle"); } catch { setState("failed"); }
  }
  return (
    <button type="button" role={state === "failed" ? "alert" : undefined} disabled={state === "busy"} onClick={() => void resolve()} className="mb-1.5 ml-2 rounded border border-[#262C35] px-2 py-0.5 text-[11px] text-[#C9CED6] hover:border-[#4A5260] disabled:opacity-60 max-sm:min-h-10">
      {state === "failed" ? "Could not resolve" : "Resolve"}
    </button>
  );
}

/** What the panel holds: written out while it is open, a tooltip while it is closed. */
const PANEL_HINT = "similar errors grouped (ids, emails, links and values ignored) · click to filter";

export function ErrorGroupsPanel({ data, open, loading, active, clock, showResolved = false, why, onToggle, onSelect, onSuggest, onResolve, onToggleShowResolved, onWhy, aiFixes, onExplain, onLoadMore, loadingMore = false }: {
  data: ErrorGroups | null | undefined; open: boolean; loading: boolean; active?: string; clock: number; showResolved?: boolean;
  onToggle: () => void; onSelect: (group: ErrorGroup) => void; onSuggest?: (group: ErrorGroup) => void;
  /** Marks a group resolved; without it the list is read-only. */
  onResolve?: (group: ErrorGroup) => void | Promise<void>; onToggleShowResolved?: () => void;
  /** One click: show the runs of the biggest open group and open its example run. `why` is the answer shown after. */
  onWhy?: (group: ErrorGroup) => void; why?: string;
  /** AI-written cause and fix per group id, for groups the rules have no fix for; "pending" while one is being written, or an error to show. */
  aiFixes?: Record<string, GroupFix | "pending" | { error: string }>;
  /** Writes an AI cause and fix for a group the rules have no fix for. */
  onExplain?: (group: ErrorGroup) => void;
  /** Asks for the next larger page of groups; given only while a larger page is allowed. Nothing is requested until it is clicked. */
  onLoadMore?: () => void; loadingMore?: boolean;
}) {
  const groups = (data?.groups ?? []).filter((group) => showResolved || !group.resolved);
  const top = onWhy ? topFailure(data?.groups ?? []) : undefined;
  return (
    <section aria-label="Error groups" aria-busy={loading} className="rounded-lg border border-[#1F242C] bg-[#0E1115]">
      <h2 className="m-0">
        <button type="button" aria-expanded={open} title={open ? undefined : PANEL_HINT} onClick={onToggle} className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs max-sm:min-h-10 text-[#8B93A1] hover:text-white">
          <span aria-hidden="true">{open ? "▾" : "▸"}</span>
          <span className="font-medium text-[#E6E9EE]">Error groups</span>
          {data ? <span className="font-mono">{data.total > groups.length ? `top ${groups.length} of ${compactNumber(data.total)}` : compactNumber(data.total)}</span> : null}
          {open ? <span className="ml-auto hidden sm:inline">{PANEL_HINT}</span> : null}
        </button>
      </h2>
      {top || (open && onResolve && onToggleShowResolved) ? (
        <div className={`flex flex-wrap items-center gap-2 border-t border-[#1F242C] px-3 py-1.5 ${open ? "" : "max-sm:hidden"}`}>
          {top && onWhy ? (
            <button type="button" onClick={() => onWhy(top)} title="Shows every run that hit the most common error and opens one, with what broke and a ready fix prompt"
              className="rounded border border-[#F4D44D] px-2 py-0.5 text-[11px] font-medium text-[#F4D44D] hover:bg-[#1A1A12] max-sm:min-h-10">Why are runs failing?</button>
          ) : null}
          {open && onResolve && onToggleShowResolved ? (
            <button type="button" aria-pressed={showResolved} onClick={onToggleShowResolved} className="rounded border border-[#262C35] px-2 py-0.5 text-[11px] text-[#C9CED6] hover:border-[#4A5260] max-sm:min-h-10">
              {showResolved ? "Hide resolved" : "Show resolved"}
            </button>
          ) : null}
          {why ? <p role="status" className="m-0 w-full text-xs text-[#E6E9EE]">{why}. The list shows those runs; the newest one is open on its failing step and a fix you can paste into your coding agent.</p> : null}
        </div>
      ) : null}
      {!open ? null : data === undefined || (data === null && loading) ? (
        <p className="border-t border-[#1F242C] px-4 py-3 text-xs text-[#8B93A1]">Loading error groups…</p>
      ) : data === null ? (
        <p className="border-t border-[#1F242C] px-4 py-3 text-xs text-[#8B93A1]">Error groups are unavailable right now.</p>
      ) : groups.length === 0 ? (
        <p className="border-t border-[#1F242C] px-4 py-3 text-xs text-[#8B93A1]">No errors in the traces that match this range and these filters.</p>
      ) : (
        <ul className="max-h-72 overflow-y-auto border-t border-[#1F242C]">
          {groups.map((group) => {
            const selected = active === group.id;
            const recovered = group.traces > 0 && group.recoveredTraces === group.traces;
            const ruleFix = suggestGroupFix(group);
            const ai = ruleFix ? undefined : aiFixes?.[group.id];
            const fix = ruleFix ?? (ai && typeof ai === "object" && "fix" in ai ? ai : null);
            const explaining = ai === "pending";
            const explainError = ai && typeof ai === "object" && "error" in ai ? ai.error : null;
            return (
              <li key={group.id} className="border-b border-[#171B21] last:border-b-0">
                <button type="button" aria-pressed={selected} onClick={() => onSelect(group)} title={shown(group.sample)}
                  className={`grid w-full grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 gap-y-0.5 px-3 py-1.5 text-left sm:grid-cols-[auto_minmax(0,1fr)_auto] ${selected ? "bg-[#161B22] shadow-[inset_3px_0_0_#F4D44D]" : "hover:bg-[#12161C]"}`}>
                  <span className="rounded bg-[#3A1C1F] px-2 py-0.5 font-mono text-xs text-[#FF8A8A]" aria-label={`${group.count} errors`}>{compactNumber(group.count)}</span>
                  <span className="min-w-0">
                    <span className="block truncate text-[13px]"><span className="text-[#8AB4FF]">{group.tool || "—"}</span>{group.errorType ? <span className="text-[#8B93A1]"> · {group.errorType}</span> : null}
                      {clock - parseTime(group.firstSeen) < NEW_GROUP_MS ? <span className="ml-2 rounded bg-[#F4D44D] px-1.5 py-px font-mono text-[10px] font-medium text-[#0B0D10]" title="First seen in the last 24 hours">New</span> : null}
                      {group.cameBack ? <span className="ml-2 rounded border border-[#F4D44D] px-1.5 py-px font-mono text-[10px] font-medium text-[#F4D44D]" title="Resolved earlier, but seen again since">Came back</span> : null}
                      {group.resolved ? <span className="ml-2 rounded border border-[#4A5260] px-1.5 py-px font-mono text-[10px] text-[#8B93A1]">Resolved</span> : null}</span>
                    <span className="block truncate font-mono text-[11px] text-[#C9CED6]">{shown(group.message) || "No message recorded"}</span>
                    {releaseLabel(group) ? <span className="block truncate font-mono text-[11px] text-[#8B93A1]">{releaseLabel(group)}</span> : null}
                    {fix ? <span className="mt-0.5 block text-[12px] leading-snug text-[#C9CED6]" title={fix.cause}><span className="mr-1.5 font-mono text-[10px] uppercase tracking-wide text-[#F4D44D]">{recovered ? "Runs finished" : ruleFix ? "Likely fix" : "AI fix"}</span>{fix.fix}</span> : null}
                    {fix?.check ? <span className="mt-0.5 block text-[12px] leading-snug text-[#C9CED6]"><span className="mr-1.5 font-mono text-[10px] uppercase tracking-wide text-[#F4D44D]">Verify</span>{fix.check}</span> : null}
                    {explaining ? <span role="status" className="mt-0.5 block text-[12px] text-[#8B93A1]">Working out the cause and fix...</span> : null}
                    {explainError ? <span role="status" className="mt-0.5 block text-[12px] text-[#FF8A8A]">{explainError}</span> : null}
                    {group.fixCheck ? <span className={`block font-mono text-[11px] ${FIX_TONE[group.fixCheck.status]}`}>{fixCheckLine(group.fixCheck, clock)}</span> : null}
                  </span>
                  <span className="col-start-2 flex flex-wrap gap-x-3 font-mono text-[11px] text-[#8B93A1] sm:col-start-3 sm:row-start-1 sm:flex-col sm:items-end">
                    <span>{compactNumber(group.traces)} trace{group.traces === 1 ? "" : "s"}</span>
                    {group.users ? <span>{compactNumber(group.users)} user{group.users === 1 ? "" : "s"} hit</span> : null}
                    <span>
                      <time dateTime={new Date(parseTime(group.firstSeen)).toISOString()} title={`First seen ${formatTime(group.firstSeen)}`}>{relativeTime(group.firstSeen, clock)}</time>
                      {" → "}
                      <time dateTime={new Date(parseTime(group.lastSeen)).toISOString()} title={`Last seen ${formatTime(group.lastSeen)}`}>{relativeTime(group.lastSeen, clock)}</time>
                    </span>
                  </span>
                </button>
                {(onSuggest && group.sampleRunId) || (onExplain && !fix && group.sampleRunId) || groupCopyText(group) || (onResolve && !group.resolved) ? (
                  <div className="ml-[3.25rem] flex flex-wrap gap-y-1 max-sm:ml-3">
                    {onExplain && !fix && !explaining && group.sampleRunId ? (
                      <button type="button" onClick={() => onExplain(group)} className="mb-1.5 mr-1.5 rounded border border-[#262C35] px-2 py-0.5 text-[11px] text-[#F4D44D] hover:border-[#F4D44D] max-sm:min-h-10">Explain with AI</button>
                    ) : null}
                    {onSuggest && group.sampleRunId ? (
                      <button type="button" onClick={() => onSuggest(group)} className="mb-1.5 rounded border border-[#262C35] px-2 py-0.5 text-[11px] text-[#F4D44D] hover:border-[#F4D44D] max-sm:min-h-10">{recovered ? "Review recovery" : "Suggest a fix"}</button>
                    ) : null}
                    {groupCopyText(group) ? <CopyMessage text={groupCopyText(group)} /> : null}
                    {onResolve && !group.resolved ? <ResolveButton onResolve={() => onResolve(group)} /> : null}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      {open && data && onLoadMore && data.total > data.groups.length && groups.length > 0 ? (
        <div className="border-t border-[#1F242C] px-3 py-1.5">
          <button type="button" disabled={loading} onClick={onLoadMore} className="rounded border border-[#262C35] px-2 py-0.5 text-[11px] text-[#C9CED6] hover:border-[#4A5260] disabled:opacity-60 max-sm:h-10">
            {loadingMore ? "Loading more…" : `Show more groups (${compactNumber(data.groups.length)} of ${compactNumber(data.total)})`}
          </button>
        </div>
      ) : null}
    </section>
  );
}
