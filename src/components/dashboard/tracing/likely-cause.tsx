"use client";

import { useCallback, useEffect, useState } from "react";
import type { RunCause } from "@/lib/run-cause";

type Answer = RunCause | { ask: true } | { off: true } | { error: string } | null;

/** The earlier step this error most likely comes from, or a plain "not enough evidence". Sits at the top of the fix box. */
export function LikelyCause({ projectId, runId, stepId, onOpenStep }: { projectId: string; runId: string; stepId: string; onOpenStep: (stepId: string) => void }) {
  const [answer, setAnswer] = useState<Answer>({ off: true });
  const load = useCallback(async (ask: boolean, signal?: AbortSignal) => {
    const response = await fetch(`/api/projects/${projectId}/runs/${encodeURIComponent(runId)}/cause`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ stepId, ask }), signal,
    }).catch(() => null);
    const body = await response?.json().catch(() => null) as Answer;
    if (signal?.aborted) return;
    // Only someone who pressed the button is told why it could not answer. Opening a run stays quiet.
    setAnswer(response?.ok && body ? body : ask ? { error: body && "error" in body ? body.error : "Couldn't look for the cause right now." } : { off: true });
  }, [projectId, runId, stepId]);
  useEffect(() => {
    // The short wait skips the request when someone is only passing through runs with the arrow keys.
    const controller = new AbortController();
    const timer = setTimeout(() => void load(false, controller.signal), 400);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [load]);
  return <LikelyCauseView answer={answer} onAsk={() => { setAnswer(null); void load(true); }} onOpenStep={onOpenStep} />;
}

export function LikelyCauseView({ answer, onAsk, onOpenStep }: { answer: Answer; onAsk: () => void; onOpenStep: (stepId: string) => void }) {
  const button = "flex h-7 w-fit items-center rounded-md border border-[#3A3420] px-2.5 text-xs text-[#E8E6DF] hover:bg-[#1E1B10] max-sm:min-h-10";
  let content;
  if (!answer) content = <p role="status" className="text-[#C9CED6]">Checking the earlier steps for the cause...</p>;
  else if ("off" in answer) return null;
  else if ("error" in answer) content = <><p role="status" className="text-[#C9CED6]">{answer.error}</p><button type="button" onClick={onAsk} className={`${button} mt-2`}>Try again</button></>;
  else if ("ask" in answer) content = <button type="button" onClick={onAsk} title="Reads this run's earlier steps with AI. Uses one AI check." className={button}>Find the likely cause</button>;
  else if (answer.stepId === null) content = <p role="status" className="text-[#C9CED6]">Not enough evidence in the earlier steps to name a cause.</p>;
  else {
    const { stepId, stepName, cause, quote } = answer;
    content = (
      <>
        <p className="font-mono text-[10px] uppercase tracking-wide text-[#F4D44D]">Likely cause, from an earlier step</p>
        <p className="mt-0.5 text-[#E8E6DF]">{cause}</p>
        <p className="mt-1 break-words font-mono text-[11px] text-[#AEB5C0]">{stepName}: {quote}</p>
        <button type="button" onClick={() => onOpenStep(stepId)} className={`${button} mt-2`}>Open that step</button>
        <p className="mt-2 text-xs text-[#8B93A1]">Written by AI from this run. Check the step before you change code.</p>
      </>
    );
  }
  return <div className="[&:not(:last-child)]:mb-3 [&:not(:last-child)]:border-b [&:not(:last-child)]:border-[#262C35] [&:not(:last-child)]:pb-3">{content}</div>;
}
