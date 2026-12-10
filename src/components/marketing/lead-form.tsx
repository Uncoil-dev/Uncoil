"use client";
import { useState } from "react";
import { leadSubmitErrorMessage } from "@/lib/lead-input";

const LABEL = "font-mono text-[10px] uppercase tracking-[0.16em] text-[#090909]/70";
const FIELD = "mt-2 block w-full border-2 border-[#090909] bg-[#eceae3] px-3 font-sans text-[15px] normal-case tracking-normal text-[#090909] transition-shadow duration-200 focus:shadow-[4px_4px_0_0_#f4d44d] focus:outline-none";

/** The contact form on a cream sheet. Posts to /api/leads; the sent and error states keep the same footprint. */
export function LeadForm({ intent = "contact" }: { intent?: string }) {
  const [state, setState] = useState<"idle" | "pending" | "success" | "error">("idle");
  const [errorMessage, setErrorMessage] = useState("");
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setState("pending");
    const form = event.currentTarget; const data = Object.fromEntries(new FormData(form).entries());
    try { const response = await fetch("/api/leads", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...data, intent, sourcePath: window.location.pathname }) }); if (!response.ok) { setErrorMessage(leadSubmitErrorMessage(response.status, await response.json().catch(() => null))); setState("error"); return; } form.reset(); setState("success"); } catch { setErrorMessage(leadSubmitErrorMessage(0, null)); setState("error"); }
  }
  // The live region stays mounted across states so screen readers announce the text when it appears.
  const status = <p role="status" className="sr-only">{state === "success" ? "Request received. We usually reply within one business day." : ""}</p>;
  if (state === "success")
    return (
      <>
        <div className="flex min-h-[26rem] flex-col justify-center border-2 border-[#090909] bg-[#090909] p-8 text-[#eceae3] shadow-[8px_8px_0_0_#f4d44d] md:p-10">
          <p className="font-pixel text-[clamp(2.2rem,4vw,3.5rem)] leading-[0.9] tracking-[-0.06em]">Request received<span className="text-[#f4d44d]">.</span></p>
          <p className="mt-4 max-w-[40ch] text-base leading-7 text-[#eceae3]/75">Thanks. We usually reply within one business day, from hello@uncoil.dev.</p>
        </div>
        {status}
      </>
    );
  return (
    <>
      <form onSubmit={submit} className="grid gap-5 border-2 border-[#090909] bg-[#eceae3] p-6 shadow-[8px_8px_0_0_#090909] md:grid-cols-2 md:p-8">
        <label className={LABEL}>Name<input required name="name" autoComplete="name" className={`${FIELD} h-12`} /></label>
        <label className={LABEL}>Work email<input required type="email" name="email" autoComplete="email" className={`${FIELD} h-12`} /></label>
        <label className={LABEL}>Company<input name="company" autoComplete="organization" className={`${FIELD} h-12`} /></label>
        <label className={LABEL}>Framework or stack<input name="stack" className={`${FIELD} h-12`} /></label>
        <label className={`${LABEL} md:col-span-2`}>What can we help with?<textarea required name="message" rows={4} className={`${FIELD} resize-y p-3 leading-6`} /></label>
        <input name="website" tabIndex={-1} autoComplete="off" className="hidden" />
        <div className="flex flex-col gap-4 md:col-span-2 md:flex-row md:items-center md:justify-between">
          {state === "error" ? (
            <p role="alert" className="border-l-4 border-[#090909] bg-[#090909]/[0.06] px-3 py-2 text-sm leading-6 text-[#090909]">{errorMessage}</p>
          ) : (
            <p className="text-sm leading-6 text-[#090909]/60">We usually reply within one business day.</p>
          )}
          <button
            disabled={state === "pending"}
            className="inline-flex min-h-14 shrink-0 items-center justify-center border-2 border-[#090909] bg-[#f4d44d] px-7 font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-[#090909] shadow-[5px_5px_0_0_#090909] transition-[transform,box-shadow] duration-200 hover:-translate-x-0.5 hover:-translate-y-0.5 hover:shadow-[8px_8px_0_0_#090909] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#090909] disabled:translate-x-0 disabled:translate-y-0 disabled:opacity-60 sm:text-xs"
          >
            {state === "pending" ? "Sending…" : "Send request"}
          </button>
        </div>
      </form>
      {status}
    </>
  );
}
