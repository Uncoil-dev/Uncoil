"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Check, Loader2, Send } from "lucide-react";
import { captureAnalytics } from "@/lib/analytics";
import { getDeploymentRegion, getUncoilRegion, getWrongRegion } from "@/lib/regions";

export type ProbeState = "idle" | "sending" | "accepted" | "failed";

/** Turns a rejected test span into a plain next step instead of a raw status code. */
export function probeFailureMessage(status: number, reason?: string): string {
  if (status === 401) return "Uncoil did not recognise this key. Copy the key again or make a new one in API keys.";
  // Ingest answers 403 only for a key paused after a long overload.
  if (status === 403) return "This key is paused: it kept sending far more than the Free plan allows. Turn it back on in API keys.";
  if (status === 429) return "Too many requests from this key right now. Wait a minute, then send the test span again.";
  if (status >= 500) return "Something went wrong on our side. Your setup is fine; try again in a moment.";
  return reason ? `The test span was not accepted: ${reason}` : "The test span was not accepted. Try again, or contact support if it keeps happening.";
}

export type CloudHealth = "checking" | "healthy" | "down" | "unreachable";

/** How often the waiting page asks again whether Uncoil itself is up. */
const HEALTH_RECHECK_MS = 30_000;

/** "down" is our own answer that something is broken; "unreachable" is no answer at all, which can be the person's network. */
export async function readCloudHealth(fetcher: typeof fetch = fetch): Promise<CloudHealth> {
  try {
    const response = await fetcher("/api/health/region", { cache: "no-store" });
    return response.ok ? "healthy" : "down";
  } catch {
    return "unreachable";
  }
}

/** Shown while Uncoil is down, so nobody hunts for a mistake in their own setup. */
export function OutageNotice({ health }: { health: CloudHealth }) {
  return (
    <div role="status">
      {health === "down" ? (
        <div className="mb-4 border border-[#f4d44d] bg-[#0E1115] p-4">
          <p className="font-sans text-[13px] font-medium leading-5 text-[#E6E9EE]">Uncoil is having a problem right now, on our side.</p>
          <p className="mt-1 font-sans text-[13px] leading-5 text-[#8B93A1]">Runs may not arrive until we fix it, even if your setup is right. When this message goes away, run your agent again. <a href="https://www.uncoil.dev/status" target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">See the status page</a>.</p>
        </div>
      ) : null}
    </div>
  );
}

/** Sends one test span so people can tell "Uncoil is broken" from "my agent is not sending". */
export function ConnectionCheck({
  apiKey,
  projectReady,
  elapsed,
  probeState,
  onProbeState,
}: {
  apiKey: string;
  projectReady: "checking" | "pass" | "fail";
  elapsed: number;
  probeState: ProbeState;
  onProbeState: (state: ProbeState) => void;
}) {
  const [health, setHealth] = useState<CloudHealth>("checking");
  const [message, setMessage] = useState("");
  const region = getUncoilRegion(getDeploymentRegion());
  const wrongRegion = useMemo(() => getWrongRegion(apiKey, region.id), [apiKey, region.id]);

  useEffect(() => {
    let cancelled = false;
    const check = () => void readCloudHealth().then((next) => { if (!cancelled) setHealth(next); });
    check();
    const id = window.setInterval(check, HEALTH_RECHECK_MS);
    return () => { cancelled = true; window.clearInterval(id); };
  }, []);

  async function sendProbe() {
    if (!apiKey) {
      onProbeState("failed");
      setMessage("The key is no longer in this browser session. If your coding agent signed in, it has its own key: run your agent and this page updates. Otherwise make a new key in API keys.");
      return;
    }
    onProbeState("sending");
    setMessage("");
    const runId = `onboarding-${crypto.randomUUID()}`;
    try {
      const response = await fetch(`${window.location.origin}/api/ingest`, {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          spanId: `${runId}-span`,
          runId,
          spanType: "run_end",
          createdAt: new Date().toISOString(),
          latencyMs: 1,
          input: "Uncoil onboarding connection check",
          output: "Connection accepted",
          traceName: "uncoil-onboarding-check",
          environment: "onboarding",
        }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(probeFailureMessage(response.status, body.error));
      }
      onProbeState("accepted");
      setMessage("Your key and our servers work. This was only a test, so we are still waiting for a real run from your agent.");
      captureAnalytics("onboarding_probe_accepted", { region: region.id });
    } catch (error) {
      const text = error instanceof Error ? error.message : "The test span could not be sent.";
      onProbeState("failed");
      setMessage(text);
      captureAnalytics("onboarding_probe_failed", { region: region.id, error: text.slice(0, 120) });
    }
  }

  return (
    <div>
      <OutageNotice health={health} />
      <details className="group border border-[#1F242C] bg-[#0E1115]" open={elapsed >= 60 ? true : undefined}>
        <summary className="cursor-pointer list-none px-4 py-3 font-mono text-[10px] uppercase tracking-[0.14em] text-[#B8BEC9] marker:hidden hover:text-[#E6E9EE]">+ Not seeing anything? Check the connection</summary>
        <div className="border-t border-[#1F242C] p-4">
          <div className="grid gap-3">
            <Row label="Project access" state={projectReady} detail={projectReady === "pass" ? "Project is ready" : projectReady === "fail" ? "Project is not available" : "Checking project access"} />
            <Row label="Cloud reachability" state={health === "checking" ? "checking" : health === "healthy" ? "pass" : "fail"} detail={health === "healthy" ? `${region.shortName} health endpoint responded` : health === "checking" ? "Checking dependencies" : "Cloud health check failed"} />
            <Row label="API key region" state={wrongRegion ? "fail" : apiKey ? "pass" : "fail"} detail={wrongRegion ? `Key belongs to ${wrongRegion.shortName}, not ${region.shortName}` : apiKey ? `${region.shortName} key is present` : "Key unavailable in this session"} />
            <Row label="Last request" state={probeState === "accepted" ? "pass" : probeState === "failed" ? "fail" : "checking"} detail={probeState === "accepted" ? "Test span accepted" : probeState === "failed" ? "Test span failed" : "No test span sent yet"} />
          </div>
          <button type="button" onClick={sendProbe} disabled={probeState === "sending" || Boolean(wrongRegion)} className="mt-5 inline-flex min-h-10 items-center gap-2 border border-[#262C35] px-4 font-mono text-[10px] uppercase tracking-[0.12em] text-[#E6E9EE] transition-colors hover:border-[#f4d44d] disabled:cursor-not-allowed disabled:opacity-45">
            {probeState === "sending" ? <Loader2 className="size-3 animate-spin" /> : <Send className="size-3" />}
            {probeState === "sending" ? "Sending test span" : "Send test span"}
          </button>
          <div role="status">{message ? <p className={`mt-3 text-sm leading-6 ${probeState === "failed" ? "text-[#FF8A8A]" : "text-[#B8BEC9]"}`}>{message}</p> : null}</div>
        </div>
      </details>
    </div>
  );
}

function Row({ label, state, detail }: { label: string; state: "checking" | "pass" | "fail"; detail: string }) {
  const Icon = state === "checking" ? Loader2 : state === "pass" ? Check : AlertTriangle;
  return (
    <div className="flex items-start gap-3 border-t border-[#1F242C] pt-3">
      <Icon className={`mt-0.5 size-3.5 shrink-0 ${state === "checking" ? "animate-spin text-[#8B93A1]" : state === "pass" ? "text-[#5BE3A0]" : "text-[#FF8A8A]"}`} aria-hidden="true" />
      <div className="min-w-0">
        <p className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#E6E9EE]">{label}</p>
        <p className="mt-1 text-sm leading-5 text-[#8B93A1]">{detail}</p>
      </div>
    </div>
  );
}
