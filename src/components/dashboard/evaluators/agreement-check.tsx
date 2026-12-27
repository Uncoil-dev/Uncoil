"use client";

import { useAiAnswers } from "@/hooks/use-hosted-ai";
import Link from "next/link";
import { useState } from "react";
import { useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { agreementSentence, MAX_AGREEMENT_RUNS, MIN_AGREEMENT_RUNS, type Agreement } from "@/lib/judge-agreement";
import { traceDigest } from "@/lib/review-utils";

type Phase = { state: "idle" } | { state: "running" } | { state: "done"; result: Agreement; stoppedByLimit: boolean } | { state: "error"; message: string };

/** Lets someone test an AI check on runs they already labelled Good or Bad, before they switch it on. */
export function AgreementCheck({ projectId, evaluatorId }: { projectId: string; evaluatorId: Id<"evaluators"> }) {
  const setup = useQuery(api.evaluators.agreementSetup, { projectId: projectId as Id<"projects">, evaluatorId, limit: MAX_AGREEMENT_RUNS });
  const [phase, setPhase] = useState<Phase>({ state: "idle" });
  const canRun = useAiAnswers(projectId, "judges");
  if (!setup) return null;
  const count = setup.runs.length;

  async function run() {
    if (!setup) return;
    setPhase({ state: "running" });
    try {
      const items = (await Promise.all(setup.runs.map(async ({ traceId }) => {
        const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/runs/${encodeURIComponent(traceId)}/spans`, { cache: "no-store" });
        if (!response.ok) return null;
        const body = await response.json() as { spans?: Parameters<typeof traceDigest>[0] };
        const digest = traceDigest(body.spans ?? []);
        return digest.output ? { traceId, input: digest.input, output: digest.output } : null;
      }))).filter((item) => item !== null);
      if (!items.length) { setPhase({ state: "error", message: "None of your labelled runs could be loaded." }); return; }
      const response = await fetch("/api/evaluators/agreement", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ projectId, evaluatorId, items }) });
      const body = await response.json() as Agreement & { stoppedByLimit?: boolean; error?: string };
      if (!response.ok) { setPhase({ state: "error", message: body.error ?? "The check could not run." }); return; }
      setPhase({ state: "done", result: body, stoppedByLimit: Boolean(body.stoppedByLimit) });
    } catch {
      setPhase({ state: "error", message: "The check could not run. Try again." });
    }
  }

  return (
    <section aria-label="Check against your labels" className="grid gap-2 rounded border border-[#1F242C] bg-[#0E1115] p-3">
      <h3 className="text-[10px] uppercase tracking-wider text-[#6B7380]">Check against your labels</h3>
      <p className="text-xs leading-5 text-[#8B93A1]">
        {count < MIN_AGREEMENT_RUNS
          ? `Mark at least ${MIN_AGREEMENT_RUNS} runs Good or Bad (a thumbs up or down, or in Human review) to see how often this check agrees with you. You have ${count}.`
          : `Runs this check on your ${count} newest labelled runs and shows how often it agrees with you. It uses ${count} AI check${count === 1 ? "" : "s"}.`}
      </p>
      <div><button type="button" onClick={() => void run()} disabled={!canRun || count < MIN_AGREEMENT_RUNS || phase.state === "running"} className="h-7 rounded border border-[#262C35] bg-[#0E1115] px-2.5 text-xs text-[#C9CED6] hover:text-white disabled:opacity-40 focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#F4D44D]">{phase.state === "running" ? "Checking…" : "Compare with my labels"}</button></div>
      {phase.state === "error" ? <p role="alert" className="text-xs text-[#FF8A8A]">{phase.message}</p> : null}
      {phase.state === "done" ? (
        <div role="status" className="grid gap-1.5 text-xs">
          <p className={phase.result.rate !== null && phase.result.rate >= 0.8 && phase.result.enough ? "text-[#5BE3A0]" : "text-[#F4D44D]"}>{agreementSentence(phase.result)}</p>
          {phase.result.missedBad || phase.result.flaggedGood ? <p className="text-[#8B93A1]">{phase.result.missedBad ? `Passed ${phase.result.missedBad} you marked Bad. ` : ""}{phase.result.flaggedGood ? `Failed ${phase.result.flaggedGood} you marked Good.` : ""}</p> : null}
          {phase.stoppedByLimit ? <p className="text-[#8B93A1]">Stopped early: today&apos;s AI checks ran out.</p> : null}
          {phase.result.disagreements.length ? <ul className="grid gap-1">{phase.result.disagreements.map((pair) => <li key={pair.traceId}><Link href={`/dashboard/${projectId}/tracing?trace=${encodeURIComponent(pair.traceId)}`} className="font-mono text-[#8AB4FF] underline">{pair.traceId}</Link> <span className="text-[#8B93A1]">you said {pair.human ? "Good" : "Bad"}, the check said {pair.judge ? "pass" : "fail"}</span></li>)}</ul> : null}
        </div>
      ) : null}
    </section>
  );
}
