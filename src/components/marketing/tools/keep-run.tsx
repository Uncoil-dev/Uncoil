"use client";

import { useEffect, useRef, useState } from "react";
import { appHref } from "@/lib/app-links";
import type { KeptRun } from "@/lib/kept-run";
import { KEEP_ARRIVING, KEEP_PATH, sendWhenReady } from "@/lib/kept-run-handoff";
import type { Analysis } from "@/lib/tools/log-checker";
import { dGhost } from "./dark-widgets";

const primary = "inline-flex min-h-12 items-center bg-[#f4d44d] px-5 font-mono text-[12px] font-medium uppercase tracking-[0.14em] !text-[#090909] shadow-[5px_5px_0_0_#eceae3] transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-[8px_8px_0_0_#eceae3] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f4d44d] disabled:opacity-60";

const many = (count: number, one: string, more = `${one}s`) => `${count.toLocaleString("en-US")} ${count === 1 ? one : more}`;

/** Offers to save the checked log as a run. It shows exactly what would be saved before anything leaves this page. */
export function KeepRun({ analysis }: { analysis: Analysis }) {
  const [run, setRun] = useState<KeptRun | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const opened = useRef<Window | null>(null);

  useEffect(() => {
    if (run) return sendWhenReady(run, () => opened.current, new URL(appHref(KEEP_PATH), window.location.href).origin);
  }, [run]);

  async function prepare() {
    setBusy(true);
    try {
      const { buildKeptRun } = await import("@/lib/kept-run");
      setRun(buildKeptRun(analysis));
      setNote("");
    } catch {
      setNote("That did not load. Try again.");
    }
    setBusy(false);
  }

  function next() {
    opened.current = window.open(`${appHref(KEEP_PATH)}${KEEP_ARRIVING}`, "_blank");
    setNote(opened.current ? "Carry on in the new tab. Keep this one open until your run shows up there." : "Your browser blocked the new tab. Allow pop-ups for this page and press Continue again.");
  }

  const failed = analysis.firstFailure;
  return (
    <section aria-label="Keep this run" className="border-2 border-[#eceae3] p-5 md:p-7">
      <h3 className="font-pixel text-[clamp(1.6rem,3vw,2.4rem)] normal-case leading-none tracking-[-0.04em]">Keep this run</h3>
      {run === null ? (
        <>
          <p className="mt-3 max-w-[60ch] text-[15px] leading-6 text-[#eceae3]/75">{failed ? "Open it in Uncoil with the failed step marked, see what went in and came out, and send a link to someone who can help." : "Open it in Uncoil, see what went in and out of each step, and send someone a link."} It is free.</p>
          <button type="button" className={`${primary} mt-5`} onClick={() => void prepare()} disabled={busy}>See what gets saved</button>
        </>
      ) : (
        <>
          <p className="mt-3 max-w-[64ch] text-[15px] leading-6 text-[#eceae3]/85">
            {many(run.steps.length, "step")} with inputs, outputs and errors. {run.hidden ? `We hid ${many(run.hidden, "secret or personal detail", "secrets or personal details")} we recognised.` : "We found no keys, emails, phone or card numbers to hide."} Names and other text stay, so look it over first.
            {run.leftOut ? ` ${many(run.leftOut, "step")} did not fit and ${run.leftOut === 1 ? "is" : "are"} left out.` : ""}
          </p>
          <ol aria-label="What gets saved" tabIndex={0} className="mt-4 max-h-80 overflow-y-auto border-2 border-[#eceae3]/35 focus-visible:outline-2 focus-visible:outline-[#f4d44d]">
            {run.steps.map((step, index) => (
              <li key={index} className="border-b border-[#eceae3]/15 p-3 font-mono text-[12px] leading-5 last:border-b-0">
                <p className="break-words">{index + 1}. {step.name}{step.failed ? <span className="ml-2 bg-[#eceae3] px-1.5 text-[#090909]">failed</span> : null}</p>
                {([["In", step.input], ["Out", step.output], ["Error", step.error === step.output ? undefined : step.error]] as const).map(([label, text]) => text ? <p key={label} className="mt-1 whitespace-pre-wrap break-words text-[#eceae3]/65"><span className="text-[#eceae3]">{label}: </span>{text}</p> : null)}
              </li>
            ))}
          </ol>
          <p className="mt-4 max-w-[64ch] text-[15px] leading-6">Nothing has been sent yet. The next page asks you to sign in or make a free account, and saves the run only when you press save.</p>
          <div className="mt-5 flex flex-wrap items-center gap-4">
            <button type="button" className={primary} onClick={next}>Continue</button>
            <button type="button" className={dGhost} onClick={() => { setRun(null); setNote(""); }}>Cancel</button>
          </div>
        </>
      )}
      {note ? <p role="status" className="mt-4 text-sm leading-6 text-[#eceae3]/80">{note}</p> : null}
    </section>
  );
}
