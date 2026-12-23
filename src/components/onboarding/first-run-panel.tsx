"use client";

import Link from "next/link";
import { formatCost } from "@/components/dashboard/tracing/format";
import type { ProbeState } from "@/components/onboarding/connection-check";
import type { FirstFailure } from "@/components/onboarding/first-failure";
import { TRIAL_DAYS } from "@/lib/checkout-trial";

type ArrivedRun = {
  runId: string;
  status: "running" | "completed" | "failed" | "cancelled";
  spanCount: number;
  totalCostUsd: number;
  primaryModel?: string;
};

function clock(seconds: number) {
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

/** Nothing was timed when the page opens on a run that had already arrived. */
const foundLabel = (elapsed: number) => (elapsed > 0 ? `First run found in ${clock(elapsed)}` : "Your agent is connected");

/** The three facts shown for an arrived run; cost stands in when no model was recorded. */
export function firstRunStats(run: ArrivedRun): Array<[string, string]> {
  return [
    ["Spans", String(run.spanCount)],
    ["Status", run.status],
    run.primaryModel ? ["Model", run.primaryModel] : ["Cost", formatCost(run.totalCostUsd)],
  ];
}

const PRIMARY = "inline-flex h-11 items-center justify-center bg-[#f4d44d] px-6 font-mono text-[12px] uppercase tracking-[0.1em] !text-[#090909] transition-colors hover:bg-[#fff4b5]";

function RunStats({ stats }: { stats: Array<[string, string]> }) {
  return (
    <dl className="grid auto-cols-fr grid-flow-col gap-px border border-[#1F242C] bg-[#1F242C]">
      {stats.map(([label, value]) => (
        <div key={label} className="min-w-0 bg-[#0B0D10] px-3 py-2.5">
          <dt className="font-mono text-[9px] uppercase tracking-[0.14em] text-[#8B93A1]">{label}</dt>
          <dd className="mt-1 truncate font-mono text-[12px] text-[#E6E9EE]">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** A first run that failed: what broke, in which step, and one button to that step. No plan or alert offers here. */
function FailedRun({ projectId, elapsed, run, failure }: { projectId: string; elapsed: number; run: ArrivedRun; failure: FirstFailure | null | undefined }) {
  const step = failure ? `&step=${encodeURIComponent(failure.stepId)}` : "";
  return (
    <div className="grid gap-6 border border-[#1F242C] bg-[#0E1115] p-5 text-[#E6E9EE] lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]" role="status" aria-live="polite">
      <div className="min-w-0">
        <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#8B93A1]">{foundLabel(elapsed)}</p>
        <p className="mt-2 font-pixel text-[clamp(1.6rem,3vw,2.25rem)] leading-none tracking-[-0.05em] [overflow-wrap:anywhere]">{failure ? `Your agent broke in ${failure.step}` : "Your agent failed"}</p>
        <div className="mt-5 min-h-[84px] border border-[#5A2A2A] bg-[#1E1314] px-4 py-3">
          <p className="font-mono text-[11px] text-[#FF8A8A] [overflow-wrap:anywhere]">{failure?.errorType || "Error"}</p>
          <p className="mt-1.5 font-sans text-[16px] leading-6 [overflow-wrap:anywhere]">
            {failure ? failure.message : failure === null ? "The error could not be loaded here. Open the run to see it." : "Finding the step that broke…"}
          </p>
        </div>
      </div>
      <div className="flex min-w-0 flex-col justify-between gap-5">
        <div className="flex flex-col items-center gap-x-6 gap-y-4 sm:flex-row">
          <Link href={`/dashboard/${projectId}/tracing?trace=${encodeURIComponent(run.runId)}${step}`} className={`${PRIMARY} max-sm:w-full`}>{failure === null ? "Open the run" : "Open the failed step"}</Link>
          <Link href={`/dashboard/${projectId}/tracing`} className="py-1 font-sans text-[13px] text-[#8B93A1] underline decoration-[#6B7380] underline-offset-4 transition-colors hover:text-[#E6E9EE]">Go to dashboard</Link>
        </div>
        <RunStats stats={firstRunStats(run).filter(([label]) => label !== "Status")} />
      </div>
    </div>
  );
}

const FAILED_PROBE_HINT = "The connection test failed, so this is a setup problem. Likely causes: the wrong region, a mistyped API key, or a network that blocks outbound requests.";

/** Hints get more specific the longer the wait lasts. */
export function hintFor(elapsed: number, probeState: ProbeState) {
  if (probeState === "failed") return FAILED_PROBE_HINT;
  if (elapsed < 20) return null;
  if (elapsed < 60) return "Run your agent once now. A single run is enough.";
  if (probeState === "accepted") return "Your key and our servers work. Start your agent from the folder that holds your .env file, or set UNCOIL_API_KEY in its environment.";
  return "Still quiet. Open “Not seeing anything?” below and send a test span to find out which side is stuck.";
}

export function FirstRunPanel({
  projectName,
  projectId,
  keyDisplay,
  elapsed,
  run,
  failure,
  probeState,
  voice = false,
}: {
  projectName: string;
  projectId: string;
  keyDisplay: string;
  elapsed: number;
  run: ArrivedRun | null;
  /** What broke in a failed run: undefined while it is being looked up, null when it could not be found. */
  failure?: FirstFailure | null;
  probeState: ProbeState;
  /** A phone agent has no code or .env file, so the hints about those stay away. */
  voice?: boolean;
}) {
  if (run?.status === "failed") return <FailedRun projectId={projectId} elapsed={elapsed} run={run} failure={failure} />;
  if (run) {
    return (
      <div className="grid gap-6 border border-[#1F242C] bg-[#0E1115] p-5 text-[#E6E9EE] lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]" role="status" aria-live="polite">
        <div>
          <div className="flex items-center gap-4">
            <span className="grid size-11 shrink-0 place-items-center bg-[#f4d44d] font-mono text-2xl leading-none text-[#090909]" aria-hidden="true">✓</span>
            <div className="min-w-0">
              <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#8B93A1]">{foundLabel(elapsed)}</p>
              <p className="font-pixel text-[clamp(1.6rem,3vw,2.25rem)] leading-none tracking-[-0.05em]">First run received.</p>
            </div>
          </div>
          <div className="mt-5"><RunStats stats={firstRunStats(run)} /></div>
          <p className="mt-3 break-all font-mono text-[11px] text-[#6B7380]">{run.runId}</p>
        </div>
        <div className="flex flex-col justify-between gap-5">
          <div className="flex flex-col gap-3 sm:flex-row">
            <Link href={`/dashboard/${projectId}/runs/${encodeURIComponent(run.runId)}`} className={PRIMARY}>Open your trace</Link>
            <Link href={`/dashboard/${projectId}/tracing`} className="inline-flex h-11 items-center justify-center border border-[#262C35] px-6 font-mono text-[12px] uppercase tracking-[0.1em] text-[#E6E9EE] transition-colors hover:border-[#f4d44d]">Go to dashboard</Link>
          </div>
          <div className="border-t border-[#1F242C] pt-4">
            <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#E6E9EE]">Next: get told when costs spike</p>
            <p className="mt-1 font-sans text-[13px] leading-5 text-[#8B93A1]">{`Cost alerts are part of Pro, with a ${TRIAL_DAYS}-day free trial.`}</p>
            <Link href={`/dashboard/${projectId}/alerts`} className="mt-3 inline-block font-mono text-[12px] uppercase tracking-[0.1em] text-[#E6E9EE] underline decoration-[#6B7380] underline-offset-4 transition-colors hover:decoration-[#f4d44d]">Set a cost alert →</Link>
          </div>
        </div>
      </div>
    );
  }

  const hint = voice ? null : hintFor(elapsed, probeState);
  return (
    <div className="border border-[#1F242C] bg-[#0E1115] px-5 py-4 text-[#E6E9EE]" role="status" aria-live="polite">
      <div className="flex items-center gap-4">
        <span className="relative flex size-3 shrink-0" aria-hidden="true">
          <span className="absolute inset-0 animate-ping bg-[#f4d44d] opacity-60 motion-reduce:animate-none" style={{ animationDuration: "2.4s" }} />
          <span className="relative size-3 bg-[#f4d44d]" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#8B93A1]">Listening for your first run</p>
          <p className="mt-1 truncate font-pixel text-2xl tracking-[-0.05em]">{projectName}</p>
        </div>
        <p className="font-mono text-sm tabular-nums text-[#f4d44d]">{clock(elapsed)}</p>
      </div>
      <p className="mt-4 truncate border-t border-[#1F242C] pt-3 font-mono text-[11px] text-[#6B7380]">{keyDisplay}</p>
      {hint ? (
        <p className="mt-3 font-sans text-[13px] leading-5 text-[#B8BEC9]">
          {hint}
          {probeState === "failed" ? <>{" "}<Link href="/docs/troubleshooting" className="underline underline-offset-4">Read the troubleshooting guide</Link>.</> : null}
        </p>
      ) : null}
    </div>
  );
}
