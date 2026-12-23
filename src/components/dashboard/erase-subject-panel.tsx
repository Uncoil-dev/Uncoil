"use client";

import { useState } from "react";
import { Search, Trash2 } from "lucide-react";
import { idsIn } from "@/lib/id-list";

const label = "grid gap-1.5 text-[11px] text-[#8B93A1]";
const field =
  "w-full border border-[#262C35] bg-[#0B0D10] px-3 py-2 font-mono text-[12px] text-[#E6E9EE] outline-none focus:border-[#F4D44D]";
type Kind = "endUser" | "session";
type Person = { value: string; runs: number; feedback: number; other: number };
type Preview = { runs: number; sessions: number; steps: number; feedback: number; moreFeedback: boolean; other: number; recent: number; people: Person[] };

const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

/** Deletes every run the listed end users or sessions appear in, after showing what will go and a typed confirmation. */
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
  const ids = idsIn(value);
  const several = ids.length > 1;
  const missing = preview?.people.filter((person) => !person.runs && !person.feedback && !person.other) ?? [];
  const confirmed = several ? again.trim() === String(preview?.runs) : again.trim() === ids[0];

  function reset(next: Partial<{ kind: Kind; value: string }>) {
    if (next.kind) setKind(next.kind);
    if (next.value !== undefined) setValue(next.value);
    setPreview(null); setAgain(""); setWord(""); setMessage("");
  }

  async function call(body: object) {
    setBusy(true); setMessage("");
    try {
      const response = await fetch(base, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, values: ids, ...body }) });
      const answer = (await response.json().catch(() => null)) as (Preview & { error?: string; references?: string[] }) | null;
      // The numbers on screen are no longer right, so they have to be looked up again.
      if (response.status === 409) { setPreview(null); setAgain(""); setWord(""); }
      if (!response.ok || !answer) throw new Error(answer?.error ?? "Something went wrong. Try again.");
      return answer;
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Something went wrong. Try again.");
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function check() {
    const answer = await call({ preview: true });
    if (answer) setPreview(answer);
  }

  async function erase() {
    const answer = await call({ confirmationWord: word, ...(several ? { confirmRuns: Number(again) } : { confirmValue: again.trim() }) });
    if (!answer) return;
    reset({ value: "" });
    const references = answer.references ?? [];
    setMessage(`${answer.runs ? `Deleted ${count(answer.runs, "run")}.` : "Deleted what was saved about them."} ${references.length === 1 ? `Reference ${references[0]} is in the audit log.` : `The audit log has a reference for each of the ${references.length} ids.`}`);
  }

  return (
    <div className="mt-5 border border-[#FF6B6B]/40 bg-[#FF6B6B]/5 p-5">
      <h3 className="text-[13px] font-semibold text-[#FF8A8A]">Delete one person&apos;s data</h3>
      <p className="mt-2 max-w-xl text-[12px] leading-5 text-[#8B93A1]">
        When someone asks you to erase their data, remove every run their end user id or session id appears in: steps, scores, comments,
        alerts, shared links, AI summaries and AI explanations. Kept runs go too. Copies you saved to datasets or experiments stay. The audit log records it without storing the id. It cannot be undone.
      </p>
      <div className="mt-4 grid max-w-md gap-3">
        <label className={label}>
          <span>Find runs by</span>
          <select value={kind} onChange={(event) => reset({ kind: event.target.value as Kind })} className={field}>
            <option value="endUser">End user ids</option>
            <option value="session">Session ids</option>
          </select>
        </label>
        <label className={label}>
          <span>{kind === "endUser" ? "End user id" : "Session id"}, or a list with one id per line (up to 100)</span>
          <textarea rows={Math.min(8, Math.max(2, value.split("\n").length))} value={value} onChange={(event) => reset({ value: event.target.value })} className={field} autoComplete="off" spellCheck={false} />
        </label>
        {!preview ? (
          <button type="button" disabled={!ids.length || busy} onClick={() => void check()} className="inline-flex w-fit items-center gap-2 !border-[#262C35] !bg-transparent px-3 py-2 text-[12px] !text-[#E6E9EE] hover:!bg-[#161A20] disabled:opacity-40">
            <Search className="size-3.5" />
            {busy ? "Looking…" : "Find their runs"}
          </button>
        ) : missing.length === preview.people.length ? (
          <p className="text-[12px] text-[#8B93A1]">Nothing found for {several ? `these ${what}s` : `this ${what}`}.</p>
        ) : (
          <>
            <div className="border border-[#262C35] bg-[#0B0D10] p-3 text-[12px] text-[#E6E9EE]">
              <p>
                {count(preview.runs, "run")}, {count(preview.steps, "step")} and {count(preview.sessions, "session")} will be deleted
                {preview.feedback ? `, and ${preview.moreFeedback ? "at least " : ""}${count(preview.feedback, "piece")} of feedback they left on other runs` : ""}.
                {preview.other ? ` Their id is also taken out of ${count(preview.other, "cost count or alert", "cost counts and alerts")}.` : ""}
              </p>
              {preview.recent ? (
                <p className="mt-2 text-[#F4D44D]">
                  {preview.recent === 1 ? "One of these runs has" : `${preview.recent.toLocaleString("en-US")} of these runs have`} a step from the last 10 minutes. Wait until they have finished: steps that arrive after the deletion are saved again.
                </p>
              ) : null}
              {several ? (
                <ul className="mt-3 max-h-48 overflow-y-auto border-t border-[#262C35] pt-2 font-mono text-[11px]">
                  {preview.people.map((person) => (
                    <li key={person.value} className="flex justify-between gap-4 py-0.5">
                      <span className="break-all">{person.value}</span>
                      <span className={`shrink-0 ${missing.includes(person) ? "text-[#FF8A8A]" : "text-[#8B93A1]"}`}>
                        {missing.includes(person) ? "not found" : count(person.runs, "run")}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
            <label className={label}>
              <span>{several ? "Type the number of runs that will be deleted" : `Type the ${what} id again`}</span>
              <input value={again} onChange={(event) => setAgain(event.target.value)} className={field} autoComplete="off" spellCheck={false} />
            </label>
            <label className={label}>
              <span>Then type <span className="font-mono text-[#E6E9EE]">DELETE</span></span>
              <input value={word} onChange={(event) => setWord(event.target.value)} className={field} autoComplete="off" spellCheck={false} />
            </label>
            <button type="button" disabled={!confirmed || word !== "DELETE" || busy} onClick={() => void erase()} className="inline-flex w-fit items-center gap-2 !border-[#FF6B6B] !bg-[#FF6B6B] px-3 py-2 text-[12px] font-semibold !text-[#0B0D10] disabled:cursor-not-allowed disabled:opacity-40">
              <Trash2 className="size-3.5" />
              {busy ? "Deleting…" : preview.runs ? `Delete ${count(preview.runs, "run")} forever` : "Delete forever"}
            </button>
          </>
        )}
        {message ? <p role="status" className="text-[12px] text-[#E6E9EE]">{message}</p> : null}
      </div>
    </div>
  );
}
