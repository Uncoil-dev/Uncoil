"use client";

import { useState } from "react";
import { Check, Mail } from "lucide-react";
import { ActionBar, SETUP_BOX } from "@/components/onboarding/setup-frame";

type SendState = "idle" | "sending" | "sent" | "error";

/**
 * Offer to mail the setup prompt to the address the person signed up with, since the prompt gets pasted into a coding
 * agent on a computer. Only on phones and tablets: hidden for a mouse, and where the page has two columns.
 */
export function EmailSetupCard({ projectId }: { projectId: string }) {
  const [state, setState] = useState<SendState>("idle");

  async function send() {
    if (state === "sending" || state === "sent") return;
    setState("sending");
    try {
      const response = await fetch("/api/lifecycle/setup-email", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ projectId, lang: "both" }) });
      const body = await response.json().catch(() => null) as { ok?: boolean } | null;
      setState(response.ok && body?.ok ? "sent" : "error");
    } catch {
      setState("error");
    }
  }

  return (
    <div className={`${SETUP_BOX} mt-[22px] pointer-fine:hidden @min-[940px]:hidden`} data-testid="email-setup-card">
      <p className="px-4 py-4 text-[15px] leading-[22px] text-[#ECEAE3]">On your phone? Get this by email and finish on your computer.</p>
      <ActionBar
        onClick={() => void send()}
        disabled={!projectId || state === "sending"}
        tone={state === "sent" ? "done" : "yellow"}
        title={state === "sending" ? "Sending..." : state === "sent" ? "Sent" : "Email me the setup"}
        icon={state === "sent" ? <Check strokeWidth={3} /> : <Mail />}
      />
      <p role="status" className="px-4 text-[14px] leading-5 text-[#ECEAE3]/70 [&:not(:empty)]:py-3">
        {state === "sent" ? "Sent. Open it on your computer." : state === "error" ? "That did not send. Try again in a moment." : ""}
      </p>
    </div>
  );
}
