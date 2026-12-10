"use client";
import { useState } from "react";
import { leadSubmitErrorMessage } from "@/lib/lead-input";

export type LeadState = "idle" | "pending" | "success" | "error";

/** Posts a form's fields to /api/leads with the page it came from, and tracks how it went. */
export function useLeadSubmit(extra: Record<string, string>) {
  const [state, setState] = useState<LeadState>("idle");
  const [errorMessage, setErrorMessage] = useState("");
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setState("pending");
    const form = event.currentTarget;
    const data = Object.fromEntries(new FormData(form).entries());
    try {
      const response = await fetch("/api/leads", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...data, ...extra, sourcePath: window.location.pathname }) });
      if (!response.ok) { setErrorMessage(leadSubmitErrorMessage(response.status, await response.json().catch(() => null))); setState("error"); return; }
      form.reset();
      setState("success");
    } catch { setErrorMessage(leadSubmitErrorMessage(0, null)); setState("error"); }
  }
  return { state, errorMessage, submit };
}
