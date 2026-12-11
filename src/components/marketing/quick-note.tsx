"use client";
import { useLeadSubmit } from "./use-lead-submit";

type Tone = "cream" | "ink";

const LABEL = "font-mono text-[10px] uppercase tracking-[0.16em]";
const TONE = {
  cream: { text: "text-[#090909]", muted: "text-[#090909]/65", field: "border-[#090909] bg-[#eceae3] text-[#090909] placeholder:text-[#090909]/40 focus:border-[#090909] focus:bg-white/50", button: "border-2 border-[#090909] shadow-[5px_5px_0_0_#090909] hover:shadow-[8px_8px_0_0_#090909]" },
  ink: { text: "text-[#eceae3]", muted: "text-[#eceae3]/65", field: "border-[#eceae3]/40 bg-[#090909] text-[#eceae3] placeholder:text-[#eceae3]/35 focus:border-[#eceae3]", button: "border-2 border-[#f4d44d] shadow-[5px_5px_0_0_#eceae3] hover:shadow-[8px_8px_0_0_#eceae3]" },
} as const;

/**
 * A two-field note (work email + what is going wrong) that lands in the founder's inbox.
 * Sits where a page used to offer only a mailto link, so a visitor can write without leaving.
 */
export function QuickNote({ tone = "cream", campaign, prompt = "What is your agent getting wrong?", placeholder = "It says done, but the refund never happened." }: { tone?: Tone; campaign: string; prompt?: string; placeholder?: string }) {
  const { state, errorMessage, submit } = useLeadSubmit({ intent: "contact", campaign });
  const t = TONE[tone];
  if (state === "success")
    return (
      <p role="status" className={`border-l-4 border-[#f4d44d] py-2 pl-4 text-base leading-7 ${t.text}`}>
        Got it. I&apos;ll reply from kb@uncoil.dev, usually within a day.
      </p>
    );
  const field = `mt-2 block w-full border-2 px-3 font-sans text-[15px] normal-case tracking-normal transition-colors duration-200 focus:outline-none ${t.field}`;
  return (
    <form onSubmit={submit} className={`grid gap-4 ${t.text}`} aria-label="Write to the builder">
      <label className={LABEL}>Work email<input required type="email" name="email" autoComplete="email" placeholder="you@company.com" className={`${field} h-12`} /></label>
      <label className={LABEL}>{prompt}<textarea required name="message" rows={3} placeholder={placeholder} className={`${field} resize-y p-3 leading-6`} /></label>
      <input name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" />
      <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
        {state === "error" ? <p role="alert" className="text-sm leading-6">{errorMessage}</p> : <p className={`text-sm leading-6 ${t.muted}`}>Goes straight to me. No newsletter.</p>}
        <button disabled={state === "pending"} className={`inline-flex min-h-12 shrink-0 items-center bg-[#f4d44d] px-6 font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-[#090909] transition-[transform,box-shadow] duration-200 hover:-translate-x-0.5 hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-current disabled:opacity-60 ${t.button}`}>
          {state === "pending" ? "Sending…" : "Send it"}
        </button>
      </div>
    </form>
  );
}
