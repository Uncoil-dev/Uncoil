"use client";

import { useState } from "react";

/** Sends the browser to the Stripe billing portal and back to the given project's billing page, or to Projects without one; false when no portal link came back. */
export async function openBillingPortal(projectId?: string) {
  try {
    const response = await fetch("/api/stripe/portal", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ projectId }) });
    const data = await response.json() as { url?: string };
    if (data.url) window.location.assign(data.url);
    return Boolean(data.url);
  } catch {
    return false;
  }
}

export function BillingPortalButton({ projectId, label = "Manage billing", className }: { projectId?: string; label?: string; className?: string }) {
  const [state, setState] = useState<"idle" | "opening" | "failed">("idle");
  const onClick = async () => {
    setState("opening");
    if (!(await openBillingPortal(projectId))) setState("failed");
  };
  return (
    <>
      <button type="button" onClick={onClick} disabled={state === "opening"} className={className}>{state === "opening" ? "Opening…" : label}</button>
      {state === "failed" ? <span role="alert" className="font-mono text-[11px] text-[#FF8A8A]">Billing did not open. Try again.</span> : null}
    </>
  );
}
