"use client";

import { useState } from "react";
import { Search, Trash2 } from "lucide-react";

const label = "grid gap-1.5 text-[11px] text-[#8B93A1]";
const field =
  "w-full border border-[#262C35] bg-[#0B0D10] px-3 py-2 font-mono text-[12px] text-[#E6E9EE] outline-none focus:border-[#F4D44D]";
type Kind = "endUser" | "session";
type Preview = { runs: number; sessions: number; steps: number };

/** Deletes every run one end user or one session appears in, after showing what will go and a typed confirmation. */
export function EraseSubjectPanel({ projectId }: { projectId: string }) {
  const [kind, setKind] = useState<Kind>("endUser");
  const [value, setValue] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [again, setAgain] = useState("");
  const [word, setWord] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const base = `/api/projects/${encodeURIComponent(projectId)}/erase`;
  const what = kind === "endUser" ? "end user" : "session";

  function reset(next: Partial<{ kind: Kind; value: string }>) {
    if (next.kind) setKind(next.kind);
    if (next.value !== undefined) setValue(next.value);
    setPreview(null); setAgain(""); setWord(""); setMessage("");
  }

  async function call(init?: RequestInit) {
    setBusy(true); setMessage("");
    try {
      const response = init ? await fetch(base, init) : await fetch(`${base}?${new URLSearchParams({ kind, value: value.trim() })}`);
      const body = (await response.json().catch(() => null)) as (Preview & { error?: string; reference?: string }) | null;
      if (!response.ok || !body) throw new Error(body?.error ?? "Something went wrong. Try again.");
      return body;
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Something went wrong. Try again.");
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function check() {
    const body = await call();
    if (body) setPreview({ runs: body.runs, sessions: body.sessions, steps: body.steps });
  }

  async function erase() {
    const body = await call({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, value: value.trim(), confirmValue: again.trim(), confirmationWord: word }) });
    if (!body) return;
    reset({ value: "" });
    setMessage(`Deleted ${body.runs} runs. Reference ${body.reference} is in the audit log.`);
  }

  return (
    <div className="mt-5 border border-[#FF6B6B]/40 bg-[#FF6B6B]/5 p-5">
      <h3 className="text-[13px] font-semibold text-[#FF8A8A]">Delete one person&apos;s data</h3>
      <p className="mt-2 max-w-xl text-[12px] leading-5 text-[#8B93A1]">
        When someone asks you to erase their data, remove every run their end user id or session id appears in: steps, scores, comments,
        alerts and shared links. Kept runs go too. Copies you saved to datasets or experiments stay. The audit log records it without storing the id. It cannot be undone.
      </p>
      <div className="mt-4 grid max-w-md gap-3">
        <label className={label}>
          <span>Find runs by</span>
          <select value={kind} onChange={(event) => reset({ kind: event.target.value as Kind })} className={field}>
            <option value="endUser">End user id</option>
            <option value="session">Session id</option>
          </select>
        </label>
        <label className={label}>
          <span>{kind === "endUser" ? "End user id" : "Session id"}</span>
          <input value={value} onChange={(event) => reset({ value: event.target.value })} className={field} autoComplete="off" spellCheck={false} />
        </label>
        {!preview ? (
          <button type="button" disabled={!value.trim() || busy} onClick={() => void check()} className="inline-flex w-fit items-center gap-2 !border-[#262C35] !bg-transparent px-3 py-2 text-[12px] !text-[#E6E9EE] hover:!bg-[#161A20] disabled:opacity-40">
            <Search className="size-3.5" />
            {busy ? "Looking…" : "Find their runs"}
          </button>
        ) : preview.runs === 0 ? (
          <p className="text-[12px] text-[#8B93A1]">No runs found for this {what}. Nothing to delete.</p>
        ) : (
          <>
            <p className="border border-[#262C35] bg-[#0B0D10] p-3 text-[12px] text-[#E6E9EE]">
              {preview.runs} runs, {preview.steps} steps and {preview.sessions} sessions will be deleted.
            </p>
            <label className={label}>
              <span>Type the {what} id again</span>
              <input value={again} onChange={(event) => setAgain(event.target.value)} className={field} autoComplete="off" spellCheck={false} />
            </label>
            <label className={label}>
              <span>Then type <span className="font-mono text-[#E6E9EE]">DELETE</span></span>
              <input value={word} onChange={(event) => setWord(event.target.value)} className={field} autoComplete="off" spellCheck={false} />
            </label>
            <button type="button" disabled={again.trim() !== value.trim() || word !== "DELETE" || busy} onClick={() => void erase()} className="inline-flex w-fit items-center gap-2 !border-[#FF6B6B] !bg-[#FF6B6B] px-3 py-2 text-[12px] font-semibold !text-[#0B0D10] disabled:cursor-not-allowed disabled:opacity-40">
              <Trash2 className="size-3.5" />
              {busy ? "Deleting…" : `Delete ${preview.runs} runs forever`}
            </button>
          </>
        )}
        {message ? <p role="status" className="text-[12px] text-[#E6E9EE]">{message}</p> : null}
      </div>
    </div>
  );
}
