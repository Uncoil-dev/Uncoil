"use client";

import { useAiAnswers } from "@/hooks/use-hosted-ai";
import { useState } from "react";
import { checkCodeRule, runCodeRule } from "@/lib/evaluator-rules";
import type { VolumeEstimate } from "@/lib/evaluator-preview";
import type { RuleTrigger } from "../../../../convex/autoScoring";

type Run = { runId: string; input: string; output: string; passed: boolean | null; reason: string };
type Reply = { results: Run[]; note: string | null; estimate: VolumeEstimate; ownKey: boolean; weeklyRuns: number };

/** Code rules are checked here, in the browser, on the outputs the server returns; the server never runs a pasted rule. */
export function judgeCodeRun(criteria: string, run: Run): Run {
  try { return { ...run, passed: runCodeRule(criteria, run.output) === 1 }; } catch (error) { return { ...run, passed: null, reason: error instanceof Error ? error.message : "The rule could not run." }; }
}

const money = (usd: number) => (usd === 0 ? "$0" : usd < 0.01 ? `$${usd.toFixed(4)}` : `$${usd.toFixed(2)}`);

export function TryOnRuns({ projectId, type, criteria, model, trigger, sampleRate, template }: { projectId: string; type: "code" | "llm_judge"; criteria: string; model?: string; trigger?: RuleTrigger; sampleRate: number; template?: string }) {
  const [state, setState] = useState<{ busy: boolean; error: string | null; reply: Reply | null }>({ busy: false, error: null, reply: null });
  const problem = type === "code" && criteria.trim() ? checkCodeRule(criteria) : null;
  const canRun = useAiAnswers(projectId, "judges") || type === "code";
  async function run() {
    setState({ busy: true, error: null, reply: null });
    try {
      const response = await fetch(`/api/projects/${projectId}/evaluators/preview`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type, criteria, model, trigger, sampleRate, template }) });
      const data = await response.json() as Reply & { error?: string };
      if (!response.ok) return setState({ busy: false, error: data.error ?? "The test could not run.", reply: null });
      setState({ busy: false, error: null, reply: type === "code" ? { ...data, results: data.results.map((item) => judgeCodeRun(criteria, item)) } : data });
    } catch { setState({ busy: false, error: "The test could not run. Check your connection and try again.", reply: null }); }
  }
  const { reply } = state;
  return (
    <div className="grid gap-2 rounded border border-[#1F242C] p-3">
      <div className="flex items-center gap-2"><h3 className="text-[10px] uppercase tracking-wider text-[#6B7380]">Try on 5 real runs</h3>
        <button type="button" onClick={() => void run()} disabled={!canRun || state.busy || !criteria.trim() || Boolean(problem)} className="ml-auto h-7 rounded border border-[#262C35] px-2.5 text-xs text-[#C9CED6] hover:text-white disabled:opacity-40">{state.busy ? "Testing…" : "Test"}</button></div>
      {!reply && !state.error ? <p className="text-[11px] leading-4 text-[#6B7380]">Runs this rule on your newest matching runs and shows the weekly volume and cost. Nothing is saved.{type === "llm_judge" ? " Each run uses one AI check." : ""}</p> : null}
      {state.error ? <p role="alert" className="text-[11px] text-[#FF8A8A]">{state.error}</p> : null}
      {reply ? (
        <>
          {reply.note ? <p role="status" className="text-[11px] leading-4 text-[#F4D44D]">{reply.note}</p> : null}
          <ul className="grid gap-1">{reply.results.map((item) => (
            <li key={item.runId} className="rounded border border-[#1F242C] bg-[#0E1115] px-2.5 py-1.5 text-[11px] leading-4"><span className={`font-mono uppercase ${item.passed === null ? "text-[#F4D44D]" : item.passed ? "text-[#5BE3A0]" : "text-[#FF8A8A]"}`}>{item.passed === null ? "error" : item.passed ? "pass" : "fail"}</span> <span className="text-[#8B93A1]">{item.output.slice(0, 120) || "(empty answer)"}</span>{item.reason ? <span className="block text-[#6B7380]">{item.reason}</span> : null}</li>
          ))}</ul>
          <p className="text-[11px] leading-4 text-[#8B93A1]">About <span className="font-mono text-[#E6E9EE]">{reply.estimate.gradesPerWeek.toLocaleString("en-US")}</span> grades a week from {reply.weeklyRuns.toLocaleString("en-US")} runs, around <span className="font-mono text-[#E6E9EE]">{money(reply.estimate.costPerWeekUsd)}</span> a week{reply.ownKey ? " (on your own model key, billed by your provider)" : ""}.{reply.estimate.capped ? " The daily cap limits this." : ""}</p>
        </>
      ) : null}
    </div>
  );
}
