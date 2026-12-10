"use client";

import { useState } from "react";
import type { FixCheck } from "@/lib/fix-check";
import { suggestGroupFix } from "@/lib/error-group-fix";
import { compactNumber, formatTime, parseTime, relativeTime } from "./format";

export type ErrorGroup = {
  id: string; tool: string; errorType: string; message: string; sample: string;
  count: number; traces: number; users?: number; firstSeen: string; lastSeen: string; sampleRunId?: string; resolved?: boolean; cameBack?: boolean;
  firstRelease?: string; lastRelease?: string;
  /** Runs that failed this way since the group was resolved, against before; only on resolved or came-back groups. */
  fixCheck?: FixCheck;
};
/** A project's verdict on a likely-fix rule. */
export type FixFeedback = { reason: string; note?: string };
export const FIX_REASON_LABELS: Record<string, string> = {
  wrong_cause: "Wrong cause", already_handled: "Already handled", not_actionable: "Not actionable",
};
export type ErrorGroups = { total: number; groups: ErrorGroup[] };

// Groups first seen within this window get a "New" tag, so fresh regressions stand out.
const NEW_GROUP_MS = 24 * 60 * 60 * 1000;

export function errorGroupLabel(group: Pick<ErrorGroup, "tool" | "errorType">) {
  return [group.tool, group.errorType].filter(Boolean).join(" · ") || "Error";
}

/** Similar errors (ids, emails, links, quoted values and numbers ignored) across every trace matching the filters, busiest first. Clicking one filters the list. */
/** The question sent to Ask AI for an example trace of a group. */
export function fixQuestion(group: Pick<ErrorGroup, "tool" | "errorType" | "message">) {
  const what = [group.tool, group.errorType, group.message].filter(Boolean).join(": ").slice(0, 300);
  return `This trace is an example of a repeated error (${what}). What is the likely cause, and what should I change to fix it?`;
}

/** Text the Copy message button puts on the clipboard: the full sample error, or the grouped message when no sample was kept. */
export function groupCopyText(group: Pick<ErrorGroup, "sample" | "message">) {
  return group.sample || group.message;
}

/** "Started in v1" and, when the latest sighting was in another release, "latest v2"; null without release data. */
export function releaseLabel(group: Pick<ErrorGroup, "firstRelease" | "lastRelease">) {
  if (!group.firstRelease) return null;
  return group.lastRelease && group.lastRelease !== group.firstRelease
    ? `Started in ${group.firstRelease} · latest ${group.lastRelease}`
    : `Started in ${group.firstRelease}`;
}

const FIX_TONE: Record<FixCheck["status"], string> = {
  fixed: "text-[#5BE3A0]", better: "text-[#F4D44D]", still_failing: "text-[#FF8A8A]", too_early: "text-[#8B93A1]", no_baseline: "text-[#8B93A1]",
};

/** "Since resolved 2h ago: 0 of 140 runs failed this way, was 9 of 120", with a plain verdict first. */
export function fixCheckLine(check: FixCheck, clock: number) {
  const verdict = { fixed: "Fix worked", better: "Better", still_failing: "Still failing", too_early: "Too early to tell", no_baseline: "No earlier failures to compare" }[check.status];
  return `${verdict} · since resolved ${relativeTime(check.since, clock)}: ${compactNumber(check.failedAfter)} of ${compactNumber(check.runsAfter)} runs failed this way, was ${compactNumber(check.failedBefore)} of ${compactNumber(check.runsBefore)}`;
}

function CopyMessage({ text }: { text: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  async function copy() {
    try { await navigator.clipboard.writeText(text); setState("copied"); } catch { setState("failed"); }
    setTimeout(() => setState("idle"), 1500);
  }
  return (
    <button type="button" onClick={() => void copy()} className="mb-1.5 ml-2 rounded border border-[#262C35] px-2 py-0.5 text-[11px] text-[#C9CED6] hover:border-[#4A5260]">
      {state === "copied" ? "Copied" : state === "failed" ? "Copy failed" : "Copy message"}
    </button>
  );
}

/** "Not useful" on a likely fix: pick why, optionally say what works here; the note then replaces the rule's text for the project. */
function NotUsefulButton({ onSubmit }: { onSubmit: (reason: string, note: string) => void | Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("wrong_cause");
  const [note, setNote] = useState("");
  const [failed, setFailed] = useState(false);
  if (!open) {
    return <button type="button" onClick={() => setOpen(true)} className="mb-1.5 ml-2 rounded border border-[#262C35] px-2 py-0.5 text-[11px] text-[#C9CED6] hover:border-[#4A5260]">Not useful</button>;
  }
  async function save() {
    try { await onSubmit(reason, note); } catch { setFailed(true); }
  }
  return (
    <span className="mb-1.5 ml-2 flex flex-wrap items-center gap-1.5">
      <select aria-label="Why the likely fix is not useful" value={reason} onChange={(event) => setReason(event.target.value)} className="rounded border border-[#262C35] bg-[#0E1115] px-1.5 py-0.5 text-[11px] text-[#C9CED6]">
        {Object.entries(FIX_REASON_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select>
      <input aria-label="What works here (optional)" value={note} maxLength={300} onChange={(event) => setNote(event.target.value)} placeholder="What works here? (optional)" className="w-56 rounded border border-[#262C35] bg-[#0E1115] px-1.5 py-0.5 text-[11px] text-[#E6E9EE]" />
      <button type="button" onClick={() => void save()} className="rounded border border-[#F4D44D] px-2 py-0.5 text-[11px] text-[#F4D44D]">{failed ? "Could not save" : "Save"}</button>
      <button type="button" onClick={() => setOpen(false)} className="text-[11px] text-[#8B93A1] hover:text-white">Cancel</button>
    </span>
  );
}

function ResolveButton({ onResolve }: { onResolve: () => void | Promise<void> }) {
  const [state, setState] = useState<"idle" | "busy" | "failed">("idle");
  async function resolve() {
    setState("busy");
    try { await onResolve(); setState("idle"); } catch { setState("failed"); }
  }
  return (
    <button type="button" role={state === "failed" ? "alert" : undefined} disabled={state === "busy"} onClick={() => void resolve()} className="mb-1.5 ml-2 rounded border border-[#262C35] px-2 py-0.5 text-[11px] text-[#C9CED6] hover:border-[#4A5260] disabled:opacity-60">
      {state === "failed" ? "Could not resolve" : "Resolve"}
    </button>
  );
}

export function ErrorGroupsPanel({ data, open, loading, active, clock, showResolved = false, onToggle, onSelect, onSuggest, onResolve, onToggleShowResolved, fixFeedback, onFixFeedback }: {
  data: ErrorGroups | null | undefined; open: boolean; loading: boolean; active?: string; clock: number; showResolved?: boolean;
  onToggle: () => void; onSelect: (group: ErrorGroup) => void; onSuggest?: (group: ErrorGroup) => void;
  /** Marks a group resolved; without it the list is read-only. */
  onResolve?: (group: ErrorGroup) => void | Promise<void>; onToggleShowResolved?: () => void;
  /** This project's verdicts by rule, and the handlers that set (reason + note) or clear (null) one; without the handler the verdicts still apply but cannot change. */
  fixFeedback?: Record<string, FixFeedback>; onFixFeedback?: (rule: string, verdict: FixFeedback | null) => void | Promise<void>;
}) {
  const groups = (data?.groups ?? []).filter((group) => showResolved || !group.resolved);
  return (
    <section aria-label="Error groups" aria-busy={loading} className="mx-4 mt-3 rounded-lg border border-[#1F242C] bg-[#0E1115]">
      <h2 className="m-0">
        <button type="button" aria-expanded={open} onClick={onToggle} className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-[#8B93A1] hover:text-white">
          <span aria-hidden="true">{open ? "▾" : "▸"}</span>
          <span className="font-medium text-[#E6E9EE]">Error groups</span>
          {data ? <span className="font-mono">{data.total > groups.length ? `top ${groups.length} of ${compactNumber(data.total)}` : compactNumber(data.total)}</span> : null}
          <span className="ml-auto hidden sm:inline">similar errors grouped (ids, emails, links and values ignored) · click to filter</span>
        </button>
      </h2>
      {open && onResolve && onToggleShowResolved ? (
        <div className="border-t border-[#1F242C] px-3 py-1.5">
          <button type="button" aria-pressed={showResolved} onClick={onToggleShowResolved} className="rounded border border-[#262C35] px-2 py-0.5 text-[11px] text-[#C9CED6] hover:border-[#4A5260]">
            {showResolved ? "Hide resolved" : "Show resolved"}
          </button>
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
            const suggested = suggestGroupFix(group);
            const verdict = suggested ? fixFeedback?.[suggested.rule] : undefined;
            // A note the team wrote replaces the rule's text; a bare "not useful" hides it.
            const fix = suggested && verdict ? (verdict.note ? { ...suggested, fix: verdict.note, label: "Your note" } : null) : suggested && { ...suggested, label: "Likely fix" };
            return (
              <li key={group.id} className="border-b border-[#171B21] last:border-b-0">
                <button type="button" aria-pressed={selected} onClick={() => onSelect(group)} title={group.sample}
                  className={`grid w-full grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 gap-y-0.5 px-3 py-1.5 text-left sm:grid-cols-[auto_minmax(0,1fr)_auto] ${selected ? "bg-[#161B22] shadow-[inset_3px_0_0_#F4D44D]" : "hover:bg-[#12161C]"}`}>
                  <span className="rounded bg-[#3A1C1F] px-2 py-0.5 font-mono text-xs text-[#FF8A8A]" aria-label={`${group.count} errors`}>{compactNumber(group.count)}</span>
                  <span className="min-w-0">
                    <span className="block truncate text-[13px]"><span className="text-[#8AB4FF]">{group.tool || "—"}</span>{group.errorType ? <span className="text-[#8B93A1]"> · {group.errorType}</span> : null}
                      {clock - parseTime(group.firstSeen) < NEW_GROUP_MS ? <span className="ml-2 rounded bg-[#F4D44D] px-1.5 py-px font-mono text-[10px] font-medium text-[#0B0D10]" title="First seen in the last 24 hours">New</span> : null}
                      {group.cameBack ? <span className="ml-2 rounded border border-[#F4D44D] px-1.5 py-px font-mono text-[10px] font-medium text-[#F4D44D]" title="Resolved earlier, but seen again since">Came back</span> : null}
                      {group.resolved ? <span className="ml-2 rounded border border-[#4A5260] px-1.5 py-px font-mono text-[10px] text-[#8B93A1]">Resolved</span> : null}</span>
                    <span className="block truncate font-mono text-[11px] text-[#C9CED6]">{group.message || "No message recorded"}</span>
                    {releaseLabel(group) ? <span className="block truncate font-mono text-[11px] text-[#8B93A1]">{releaseLabel(group)}</span> : null}
                    {group.fixCheck ? <span title={fixCheckLine(group.fixCheck, clock)} className={`block truncate font-mono text-[11px] ${FIX_TONE[group.fixCheck.status]}`}>{fixCheckLine(group.fixCheck, clock)}</span> : null}
                    {fix ? <span className="mt-0.5 block text-[12px] leading-snug text-[#C9CED6]" title={fix.cause}><span className="mr-1.5 font-mono text-[10px] uppercase tracking-wide text-[#F4D44D]">{fix.label}</span>{fix.fix}</span> : null}
                    {suggested && verdict && !fix ? <span className="mt-0.5 block font-mono text-[11px] text-[#8B93A1]">Likely fix hidden: marked not useful ({FIX_REASON_LABELS[verdict.reason] ?? verdict.reason})</span> : null}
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
                {(onSuggest && group.sampleRunId) || groupCopyText(group) || (onResolve && !group.resolved) || (onFixFeedback && suggested) ? (
                  <div className="ml-[3.25rem] flex">
                    {onSuggest && group.sampleRunId ? (
                      <button type="button" onClick={() => onSuggest(group)} className="mb-1.5 rounded border border-[#262C35] px-2 py-0.5 text-[11px] text-[#F4D44D] hover:border-[#F4D44D]">Suggest a fix</button>
                    ) : null}
                    {groupCopyText(group) ? <CopyMessage text={groupCopyText(group)} /> : null}
                    {onFixFeedback && suggested ? (verdict
                      ? <button type="button" onClick={() => void onFixFeedback(suggested.rule, null)} className="mb-1.5 ml-2 rounded border border-[#262C35] px-2 py-0.5 text-[11px] text-[#C9CED6] hover:border-[#4A5260]">Show likely fix again</button>
                      : <NotUsefulButton onSubmit={(reason, note) => onFixFeedback(suggested.rule, { reason, note })} />) : null}
                    {onResolve && !group.resolved ? <ResolveButton onResolve={() => onResolve(group)} /> : null}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
