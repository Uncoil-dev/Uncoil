"use client";

import { useAiAnswers } from "@/hooks/use-hosted-ai";
import Link from "next/link";
import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { RoleNote, useProjectAccess } from "../project-access";
import { runInputForTestSet } from "../add-to-test-set-button";
import { BatchLimitError, batchSummary, runBatch, runOutputForCheck, type BatchResult } from "./batch-select";

const button = "h-7 rounded-md border border-[#262C35] px-2.5 text-xs text-[#E6E9EE] hover:bg-[#1F242C] disabled:opacity-40 max-sm:h-11";

/** Shown while runs are ticked in the list: acts on all of them at once. */
export function BatchBar({ projectId, runIds, onClear }: { projectId: string; runIds: string[]; onClear: () => void }) {
  const { canChange, known } = useProjectAccess(projectId);
  const judgesAnswer = useAiAnswers(projectId, "judges");
  const sets = useQuery(api.evaluation.listDatasets, { projectId: projectId as Id<"projects"> });
  const addRun = useMutation(api.evaluation.promoteTraceToDataset);
  const createSet = useMutation(api.evaluation.createDataset);
  const evaluators = useQuery(api.evaluators.list, { projectId: projectId as Id<"projects"> });
  const [open, setOpen] = useState(false);
  const [checkOpen, setCheckOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [note, setNote] = useState("");

  async function addAll(datasetId?: string) {
    setPending(true);
    setOpen(false);
    setNote("");
    try {
      const target = datasetId ?? (await createSet({ projectId: projectId as Id<"projects">, name: "Test set" }).catch(() => createSet({ projectId: projectId as Id<"projects">, name: `Test set ${new Date().toISOString().slice(0, 10)}` })));
      const result = await runBatch(runIds, async (runId) => {
        const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/runs/${encodeURIComponent(runId)}/spans`, { cache: "no-store" });
        if (!response.ok) throw new Error("spans");
        const input = runInputForTestSet(((await response.json()) as { spans?: Array<{ parentSpanId?: string; input?: string }> }).spans ?? null);
        if (!input) return false; // a run with no recorded input cannot become a test case
        await addRun({ projectId: projectId as Id<"projects">, datasetId: target as Id<"datasets">, traceId: runId, input });
        return true;
      });
      setNote(`Test set: ${batchSummary(result, "added")}`);
    } catch {
      setNote("Could not add these runs. Try again.");
    } finally {
      setPending(false);
    }
  }

  async function spansOf(runId: string) {
    const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/runs/${encodeURIComponent(runId)}/spans`, { cache: "no-store" });
    if (!response.ok) throw new Error("spans");
    return ((await response.json()) as { spans?: Array<{ parentSpanId?: string; input?: string; output?: string }> }).spans ?? null;
  }

  // Each run goes through the same route as a single check, so AI checks on Uncoil's key stay inside the project's limits.
  async function checkAll(evaluatorId: string) {
    setPending(true);
    setCheckOpen(false);
    setNote("");
    try {
      const result: BatchResult = await runBatch(runIds, async (runId) => {
        const output = runOutputForCheck(await spansOf(runId));
        if (!output) return false;
        const response = await fetch("/api/evaluators/run", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ projectId, evaluatorId, traceId: runId, output }) });
        // A limit, or a check that can't grade one answer: the same for every run, so it stops and says why.
        if (response.status === 429 || response.status === 422) throw new BatchLimitError(((await response.json().catch(() => null)) as { error?: string } | null)?.error ?? "AI check limit reached");
        if (!response.ok) throw new Error("check");
        return true;
      }, 2);
      setNote(`Check: ${batchSummary(result, "scored")}${result.limitHit ? `. ${result.limitHit}` : ""}`);
    } catch {
      setNote("Could not run the check. Try again.");
    } finally {
      setPending(false);
    }
  }

  const active = (evaluators ?? []).filter((evaluator) => evaluator.active !== false && (judgesAnswer || evaluator.type === "code"));

  return (
    <div role="region" aria-label="Actions for selected runs" className="mt-3 flex flex-wrap items-center gap-2 border border-[#262C35] bg-[#111418] px-3 py-2 text-xs text-[#C9CED6]">
      <span className="font-medium text-white">{runIds.length} selected</span>
      {canChange ? <>
        <span className="relative">
          <button type="button" disabled={pending || sets === undefined} aria-haspopup={sets && sets.length > 1 ? "menu" : undefined} aria-expanded={sets && sets.length > 1 ? open : undefined}
            onClick={() => (sets && sets.length > 1 ? setOpen(!open) : void addAll(sets?.[0]?._id))} className={button}>
            {pending ? "Adding…" : "Add to test set"}
          </button>
          {open && sets ? (
            <ul role="menu" onKeyDown={(event) => { if (event.key === "Escape") setOpen(false); }} className="absolute left-0 top-8 z-20 min-w-48 border border-[#262C35] bg-[#0E1115] py-1">
              {sets.map((set) => <li key={set._id} role="none"><button type="button" role="menuitem" onClick={() => void addAll(set._id)} className="block w-full px-3 py-1.5 text-left hover:bg-[#1F242C]">{set.name}</button></li>)}
            </ul>
          ) : null}
        </span>
        <span className="relative">
          <button type="button" disabled={pending || active.length === 0} aria-haspopup="menu" aria-expanded={checkOpen} title={active.length === 0 ? "Create a check in Evaluation first" : undefined}
            onClick={() => setCheckOpen(!checkOpen)} className={button}>Run a check</button>
          {checkOpen ? (
            <ul role="menu" onKeyDown={(event) => { if (event.key === "Escape") setCheckOpen(false); }} className="absolute left-0 top-8 z-20 min-w-48 border border-[#262C35] bg-[#0E1115] py-1">
              {active.map((evaluator) => <li key={evaluator._id} role="none"><button type="button" role="menuitem" onClick={() => void checkAll(evaluator._id)} className="block w-full px-3 py-1.5 text-left hover:bg-[#1F242C]">{evaluator.name}</button></li>)}
            </ul>
          ) : null}
        </span>
        <Link href={`/dashboard/${projectId}/batch-actions`} title="Close stuck runs, send to review or score every run that matches" className={`${button} inline-flex items-center`}>All matching runs</Link>
      </> : null}
      <button type="button" onClick={onClear} className={button}>Clear</button>
      {known && !canChange ? <RoleNote need="change" className="w-full" /> : null}
      {note ? <span role="status" className="text-[#F4D44D]">{note}</span> : null}
    </div>
  );
}
