"use client";

import { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useProjectAccess } from "./project-access";

type Preview = { runs: number; steps: number; recent: number };

/** Asks the server to count or delete one run. Deleting repeats the id and the word, which the server checks again. */
export async function eraseRun(projectId: string, runId: string, confirmationWord?: string) {
  const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/erase`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ kind: "run", values: [runId], ...(confirmationWord === undefined ? { preview: true } : { confirmValue: runId, confirmationWord }) }),
  });
  const answer = (await response.json().catch(() => null)) as (Preview & { error?: string }) | null;
  if (!response.ok || !answer) throw new Error(answer?.error ?? "Something went wrong. Try again.");
  return answer;
}

/** What goes and what stays, shown before the word is typed. A `complete` run was saved from a log in one go, so no step can still arrive. */
export function DeleteRunFacts({ preview, complete = false }: { preview: Preview | null; complete?: boolean }) {
  return (
    <div className="space-y-2 text-[13px] leading-5 text-[#C9CED6]">
      <p>
        {preview?.steps ? `This run and its ${preview.steps === 1 ? "one step" : `${preview.steps.toLocaleString("en-US")} steps`} will be deleted` : "This run will be deleted"} for
        everyone in the project, with its comments, scores, alerts, share links and AI summary. It cannot be undone.
      </p>
      <p className="text-[#8B93A1]">Copies you saved to a dataset or experiment stay, and so do files you downloaded. Backups are deleted after 14 days.</p>
      {preview?.recent && !complete ? <p className="text-[#F4D44D]">This run has a step from the last 10 minutes. Wait until it has finished: steps that arrive after the deletion are saved again.</p> : null}
    </div>
  );
}

/** Deletes the open run after the word DELETE is typed. Only for people the server lets delete data. */
export function DeleteRunButton({ projectId, runId, className }: { projectId: string; runId: string; className: string }) {
  const { canAdmin } = useProjectAccess(projectId);
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [word, setWord] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  if (!canAdmin) return null;

  function show(next: boolean) {
    if (busy) return;
    setOpen(next);
    setWord("");
    setProblem(null);
    if (next) eraseRun(projectId, runId).then(setPreview, (error: Error) => setProblem(error.message));
  }

  async function remove() {
    if (word !== "DELETE" || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      await eraseRun(projectId, runId, word);
      // A full page load, so no copy of the run is left in this tab's memory.
      window.location.replace(`/dashboard/${encodeURIComponent(projectId)}/tracing`);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Something went wrong. Try again.");
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" onClick={() => show(true)} className={`${className} !text-[#FF8A8A]`}>Delete run…</button>
      <Dialog open={open} onOpenChange={show}>
        {/* The trace behind closes on Escape and steps with the arrow keys, so key presses stay in the box. */}
        <DialogContent onKeyDown={(event) => event.stopPropagation()} className="border-[#262C35] bg-[#0B0D10] text-[#E6E9EE] sm:max-w-md [&_[data-slot=dialog-close]]:text-[#8B93A1]">
          <DialogTitle className="text-sm font-semibold">Delete this run?</DialogTitle>
          <DialogDescription className="break-all font-mono text-[11px] text-[#8B93A1]">{runId}</DialogDescription>
          <DeleteRunFacts preview={preview} complete={runId.startsWith("kept_")} />
          <form onSubmit={(event) => { event.preventDefault(); void remove(); }} className="grid gap-3">
            <label className="grid gap-1.5 text-[12px] text-[#8B93A1]">
              <span>Type <span className="font-mono text-[#E6E9EE]">DELETE</span> to confirm</span>
              <input value={word} onChange={(event) => setWord(event.target.value)} autoComplete="off" spellCheck={false} className="w-full border border-[#262C35] bg-[#0B0D10] px-3 py-2 font-mono text-[12px] text-[#E6E9EE] outline-none focus:border-[#F4D44D] max-sm:text-base" />
            </label>
            {problem ? <p role="alert" className="text-[12px] text-[#FF8A8A]">{problem}</p> : null}
            <div className="flex gap-2">
              <button type="submit" disabled={word !== "DELETE" || busy} className="h-8 !border-[#FF6B6B] !bg-[#FF6B6B] px-3 text-[12.5px] font-semibold !text-[#0B0D10] disabled:cursor-not-allowed disabled:opacity-40 max-sm:h-10">{busy ? "Deleting…" : "Delete forever"}</button>
              <button type="button" disabled={busy} onClick={() => show(false)} className="h-8 !border-[#262C35] !bg-transparent px-3 text-[12.5px] !text-[#E6E9EE] hover:!bg-[#161A20] max-sm:h-10">Cancel</button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
