"use client";

import { userInput } from "@/lib/internal-calls";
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

/**
 * Adds this run to a test set in one click. Picking a set adds it; with no sets yet, one click makes
 * "Test set" and adds the run to it. A run already in the set is not added twice.
 */
export function AddToTestSetButton({ projectId, runId, input, className }: { projectId: string; runId: string; input: string; className: string }) {
  const { canChange } = useProjectAccess(projectId);
  const sets = useQuery(api.evaluation.listDatasets, { projectId: projectId as Id<"projects"> });
  const addRun = useMutation(api.evaluation.promoteTraceToDataset);
  const createSet = useMutation(api.evaluation.createDataset);
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  if (sets === undefined || !canChange) return null;
  const disabled = pending || !input;

  async function add(datasetId?: string) {
    setPending(true);
    setNote(null);
    try {
      // A set named "Test set" may exist that this member cannot see, so a taken name falls back to a numbered one.
      const target = datasetId ?? (await createSet({ projectId: projectId as Id<"projects">, name: "Test set" }).catch(() => createSet({ projectId: projectId as Id<"projects">, name: `Test set ${new Date().toISOString().slice(0, 10)}` })));
      await addRun({ projectId: projectId as Id<"projects">, datasetId: target as Id<"datasets">, traceId: runId, input });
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
      <button type="button" disabled={disabled} aria-haspopup={sets.length > 1 ? "menu" : undefined} aria-expanded={sets.length > 1 ? open : undefined}
        title={input ? "Save this run's input as a test case" : "This run has no recorded input to test with"}
        onClick={() => (sets.length > 1 ? setOpen(!open) : void add(sets[0]?._id))}
        className={`${className} ${note === "Added to test set" ? "border-[#F4D44D] text-[#F4D44D]" : ""} disabled:opacity-40`}>
        {note === "Added to test set" ? "Added ✓" : "Add to test set"}
      </button>
      {open ? (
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
