"use client";

import { userInput } from "@/lib/internal-calls";
import { requestOf, type PromptStep } from "@/lib/fix-prompt-steps";
import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { useProjectAccess } from "./project-access";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";

// Test-set rows hold up to 20,000 characters per column.
const MAX_INPUT = 20_000;

/** A completed SDK run with no recorded request cannot be replayed from a child tool argument. */
export function runInputForTestSet(spans: ReadonlyArray<{ parentSpanId?: string; input?: string; spanType?: string }> | null) {
  const roots = spans?.filter((span) => !span.parentSpanId) ?? [];
  if (roots.some((span) => span.spanType === "error" || span.spanType === "run_end") && !roots.some((span) => span.input?.trim())) return "";
  return userInput(spans).slice(0, MAX_INPUT);
}

/** What a run without a recorded request was probably asked: the newest user message in its first model call. */
export function suggestedRequest(spans: ReadonlyArray<Pick<PromptStep, "spanId" | "spanType" | "parentSpanId" | "createdAt"> & Partial<PromptStep>> | null) {
  if (!spans || runInputForTestSet(spans)) return "";
  const blank = { input: "", output: "", modelId: "", toolName: "", errorType: "", errorMessage: "" };
  return requestOf(spans.map((span) => ({ ...blank, ...span })).sort((a, b) => a.createdAt.localeCompare(b.createdAt))).trim().slice(0, MAX_INPUT);
}

/**
 * Adds this run to a test set in one click. Picking a set adds it; with no sets yet, one click makes
 * "Test set" and adds the run to it. A run already in the set is not added twice.
 * A run without a recorded request can still hold the message its model got. That is a guess, so `suggestion` is shown
 * to be checked and corrected first.
 */
export function AddToTestSetButton({ projectId, runId, input, suggestion = "", className }: { projectId: string; runId: string; input: string; suggestion?: string; className: string }) {
  const { canChange } = useProjectAccess(projectId);
  const sets = useQuery(api.evaluation.listDatasets, { projectId: projectId as Id<"projects"> });
  const addRun = useMutation(api.evaluation.promoteTraceToDataset);
  const createSet = useMutation(api.evaluation.createDataset);
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [edited, setEdited] = useState<string | null>(null);
  const [chosen, setChosen] = useState("");
  if (sets === undefined || !canChange) return null;
  const asks = !input && Boolean(suggestion);
  const request = asks ? (edited ?? suggestion).trim() : input;
  const disabled = pending || !request && !asks;
  const opens = asks || sets.length > 1;

  async function add(datasetId?: string) {
    setPending(true);
    setNote(null);
    try {
      // A set named "Test set" may exist that this member cannot see, so a taken name falls back to a numbered one.
      const target = datasetId ?? (await createSet({ projectId: projectId as Id<"projects">, name: "Test set" }).catch(() => createSet({ projectId: projectId as Id<"projects">, name: `Test set ${new Date().toISOString().slice(0, 10)}` })));
      await addRun({ projectId: projectId as Id<"projects">, datasetId: target as Id<"datasets">, traceId: runId, input: request });
      setNote("Added to test set");
      setOpen(false);
    } catch {
      setNote("Could not add this run. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <span className="relative" key={runId}>
      {note === "Added to test set" ? <span role="status" className="sr-only">Added to test set</span> : null}
      <button type="button" disabled={disabled} aria-haspopup={asks ? "dialog" : opens ? "menu" : undefined} aria-expanded={opens ? open : undefined}
        title={input ? "Save this run's input as a test case" : asks ? "Check this run's request and save it as a test case" : "This run has no recorded input to test with"}
        onClick={() => (opens ? setOpen(!open) : void add(sets[0]?._id))}
        className={`${className} ${note === "Added to test set" ? "border-[#F4D44D] text-[#F4D44D]" : ""} disabled:opacity-40`}>
        {note === "Added to test set" ? "Added ✓" : "Add to test set"}
      </button>
      {open && asks ? (
        <form role="dialog" aria-label="Add to test set" onSubmit={(event) => { event.preventDefault(); void add(chosen || sets[0]?._id); }}
          className="absolute right-0 top-8 z-10 w-72 max-w-[calc(100vw-2rem)] rounded-md border border-[#262C35] bg-[#0E1115] p-3 text-xs text-[#C9CED6] shadow-[0_16px_40px_rgba(0,0,0,0.6)]">
          <label className="block font-medium text-[#E6E9EE]">
            Request to test with
            <textarea autoFocus rows={4} maxLength={MAX_INPUT} value={edited ?? suggestion} onChange={(event) => setEdited(event.target.value)}
              className="mt-1.5 block w-full resize-y rounded-md border border-[#262C35] bg-[#111418] p-2 font-normal text-[#E6E9EE] outline-none focus:border-[#F4D44D]" />
          </label>
          <p className="mt-1.5 text-[#8B93A1]">The run did not record its request. This is the message its model got, so check it first.</p>
          {sets.length > 1 ? (
            <label className="mt-2 block">
              Test set
              <select value={chosen || sets[0]._id} onChange={(event) => setChosen(event.target.value)} className="mt-1 block h-8 w-full rounded-md border border-[#262C35] bg-[#111418] px-2 text-[#E6E9EE]">
                {sets.map((set) => <option key={set._id} value={set._id}>{set.name}</option>)}
              </select>
            </label>
          ) : null}
          <div className="mt-3 flex justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className="h-8 rounded-md px-2 hover:bg-[#1F242C] max-sm:h-10">Cancel</button>
            <button type="submit" disabled={pending || !request} className="h-8 rounded-md bg-[#F4D44D] px-3 font-medium text-[#0B0D10] disabled:opacity-40 max-sm:h-10">Add</button>
          </div>
        </form>
      ) : open ? (
        <ul role="menu" onKeyDown={(event) => { if (event.key === "Escape") setOpen(false); }} className="absolute right-0 top-8 z-10 min-w-48 rounded-md border border-[#262C35] bg-[#0E1115] py-1 text-xs text-[#C9CED6]">
          {sets.map((set) => (
            <li key={set._id} role="none"><button type="button" role="menuitem" disabled={pending} onClick={() => void add(set._id)} className="block w-full px-3 py-1.5 text-left hover:bg-[#1F242C]">{set.name}</button></li>
          ))}
        </ul>
      ) : null}
      {note && note !== "Added to test set" ? <span role="alert" className="ml-2 text-xs text-[#FF8A8A]">{note}</span> : null}
    </span>
  );
}
