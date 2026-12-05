"use client";
import { useState } from "react";
import { leadSubmitErrorMessage } from "@/lib/lead-input";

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
  if (state === "success") return <><div className="border-2 border-[#090909] bg-[#f4d44d] p-6 shadow-[8px_8px_0_0_#090909]"><p className="font-mono text-[10px] uppercase tracking-widest">Request received</p><p className="mt-3 text-sm leading-6">Thanks—we usually reply within one business day.</p></div>{status}</>;
  const field = "mt-2 w-full border-2 border-[#eceae3]/40 bg-[#090909] px-3 text-[#eceae3] focus:border-[#f4d44d] focus:outline-none";
  return <><form onSubmit={submit} className="grid gap-5 border-2 border-[#090909] bg-[#090909] p-6 text-[#eceae3] shadow-[8px_8px_0_0_#f4d44d] md:grid-cols-2 md:p-8"><div className="md:col-span-2"><p className="font-mono text-[10px] uppercase tracking-widest text-[#f4d44d]">Start a conversation</p><p className="mt-2 text-sm text-[#eceae3]/70">Tell us enough to route your request to the right person.</p></div><label className="text-xs">Name<input required name="name" autoComplete="name" className={`${field} h-11`} /></label><label className="text-xs">Work email<input required type="email" name="email" autoComplete="email" className={`${field} h-11`} /></label><label className="text-xs">Company<input name="company" autoComplete="organization" className={`${field} h-11`} /></label><label className="text-xs">Framework or stack<input name="stack" className={`${field} h-11`} /></label><label className="text-xs md:col-span-2">What can we help with?<textarea required name="message" rows={4} className={`${field} p-3`} /></label><input name="website" tabIndex={-1} autoComplete="off" className="hidden" /><button disabled={state === "pending"} className="h-14 bg-[#f4d44d] px-5 font-mono text-[11px] uppercase tracking-[0.14em] text-black transition-colors hover:bg-[#eceae3] disabled:opacity-50 md:col-span-2">{state === "pending" ? "Sending…" : "Send request"}</button>{state === "error" ? <p role="alert" className="text-sm text-[#fff4b5] md:col-span-2">{errorMessage}</p> : null}</form>{status}</>;
}
