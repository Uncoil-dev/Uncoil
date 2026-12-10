"use client";

import { useState } from "react";
import { Mail } from "lucide-react";

type SendState = "idle" | "sending" | "sent" | "error";

/**
 * Phone-only offer to mail the setup prompt and steps to the address the person signed up with,
 * since the prompt gets pasted into a coding agent on a computer. Hidden from the medium breakpoint up.
 */
export function EmailSetupCard({ projectId, lang }: { projectId: string; lang: "python" | "typescript" }) {
  const [state, setState] = useState<SendState>("idle");

  async function send() {
    setState("sending");
    try {
      const response = await fetch("/api/lifecycle/setup-email", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ projectId, lang }) });
      const body = await response.json().catch(() => null) as { ok?: boolean } | null;
      setState(response.ok && body?.ok ? "sent" : "error");
    } catch {
      setState("error");
    }
  }

  return (
    <div className="mb-4 border border-[#1F242C] bg-[#0E1115] p-4 md:hidden" data-testid="email-setup-card">
      <p className="font-sans text-[14px] leading-5 text-[#E6E9EE]">Setting up from your phone? Get the steps by email and finish on your computer.</p>
      <button
        type="button"
        onClick={send}
        disabled={state === "sending" || state === "sent"}
        className="mt-3 inline-flex h-11 w-full items-center justify-center gap-2 bg-[#f4d44d] px-5 font-mono text-[11px] uppercase tracking-[0.14em] !text-[#090909] transition-colors hover:bg-[#fff4b5] disabled:opacity-70"
      >
        <Mail className="size-4" />
        {state === "sending" ? "Sending…" : state === "sent" ? "Sent" : "Email me the setup"}
      </button>
      <p role="status" className="mt-2 font-sans text-[12px] leading-5 text-[#8B93A1]">
        {state === "sent" ? "Check your sign-in email. The prompt and steps are in it." : state === "error" ? "That did not send. Try again in a moment." : "Sent to the email you signed up with."}
      </p>
    </div>
  );
}
