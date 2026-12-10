"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";

type Outcome = { ok: boolean; message: string };

/** Posts one run to the project's saved endpoint and turns the answer into one plain sentence. */
export async function sendRunToEndpoint(projectId: string, runId: string, doFetch: typeof fetch = fetch): Promise<Outcome> {
  try {
    const response = await doFetch(`/api/projects/${projectId}/runs/${encodeURIComponent(runId)}/send-to-webhook`, { method: "POST" });
    const data = (await response.json().catch(() => ({}))) as { ok?: boolean; host?: string; error?: string };
    if (response.ok && data.ok) return { ok: true, message: `Sent to ${data.host ?? "your endpoint"}` };
    return { ok: false, message: data.error ?? "Could not send this run." };
  } catch {
    return { ok: false, message: "Could not send this run." };
  }
}

/**
 * "Send to endpoint" on the trace header. Posts the run and its steps (scrubbed, signed when a secret is set)
 * to the address saved in project settings. Without one, it points to the setting instead.
 */
export function SendRunButton({ projectId, runId, className }: { projectId: string; runId: string; className: string }) {
  const settings = useQuery(api.runWebhook.getSettings, { projectId: projectId as Id<"projects"> });
  const [pending, setPending] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  if (!settings) return null;

  if (!settings.configured) {
    return (
      <Link href={`/dashboard/${projectId}/settings#run-endpoint`} title="Choose where runs are sent" className={className}>
        Set up endpoint
      </Link>
    );
  }

  async function send() {
    setPending(true);
    setOutcome(null);
    setOutcome(await sendRunToEndpoint(projectId, runId));
    setPending(false);
  }

  return (
    <>
      <button type="button" onClick={() => void send()} disabled={pending} title={`Send this run as JSON to ${settings.host}`} className={`${className} disabled:opacity-40`}>
        {pending ? "Sending" : "Send to endpoint"}
      </button>
      {outcome ? (
        <span role={outcome.ok ? "status" : "alert"} className={`text-xs ${outcome.ok ? "text-black/60" : "text-red-700"}`}>{outcome.message}</span>
      ) : null}
    </>
  );
}
