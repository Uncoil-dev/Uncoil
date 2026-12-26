"use client";

import { useState } from "react";
import { openBillingPortal } from "./billing-portal";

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
