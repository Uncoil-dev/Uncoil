"use client";

import { SELF_HOSTED_TIER } from "@/lib/self-hosted";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useMutation, useQuery } from "convex/react";

import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import type { FunctionReturnType } from "convex/server";
import { RoleNote, useProjectAccess } from "@/components/dashboard/project-access";
import { useConvexAuthReadiness } from "@/hooks/use-convex-auth-readiness";
import { AI_CHECK_LEVEL_PRICES, AI_CHECK_PACKS, AI_CHECKS_ON_SALE } from "@/lib/ai-check-packs";
import { AI_CHECK_LEVELS } from "@/lib/plan-limits";

export type AiCheckSummary = FunctionReturnType<typeof api.aiChecks.summary>;

const label = "font-mono text-[10px] uppercase tracking-[0.2em] text-[#8B93A1]";
const n = (value: number) => value.toLocaleString("en-US");
const date = (ms: number) => new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const dollars = (cents: number) => `$${cents / 100}`;

/** Opens checkout for a pack or level, or applies a level change; returns where to go next, if anywhere. */
export async function requestAiChecks(projectId: string, body: { pack: string } | { level: number }) {
  const response = await fetch("/api/stripe/ai-checks", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ projectId, ...body }) });
  const data = await response.json() as { url?: string; ok?: boolean; error?: string };
  if (!response.ok) throw new Error(data.error || "Checkout is unavailable right now.");
  return data.url ?? null;
}

/** A little longer than the server keeps a no, so each try gets a fresh answer. */
const ASK_AGAIN_MS = 65_000;

/** Whether checks can be bought now. When this can't be read the buttons stay, because the checkout asks again before it takes money. */
async function readForSale() {
  try {
    const response = await fetch("/api/stripe/ai-checks");
    return !response.ok || ((await response.json()) as { forSale?: boolean }).forSale !== false;
  } catch {
    return true;
  }
}

/** What the section says about the balance: own checks first, then top-ups, then paused. */
export function aiCheckStatus(summary: AiCheckSummary) {
  const limit = summary.monthlyLimit ?? summary.dailyLimit;
  const used = summary.monthlyLimit !== null ? summary.usedThisMonth : summary.usedToday;
  const ownLeft = limit === null ? null : Math.max(0, limit - used);
  const fill = limit ? Math.min(100, (used / limit) * 100) : 0;
  const status = !summary.aiOn ? "Off" : summary.aiPaused ? "Paused" : ownLeft === null ? "No limit" : ownLeft + summary.topupChecksLeft === 0 ? "Paused" : ownLeft === 0 ? "Using top-ups" : fill >= 80 ? "Getting close" : "On track";
  return { limit, used, ownLeft, fill, status };
}

/** Billing page section for AI checks on Uncoil's model: what is left, the monthly level, top-ups, daily use and top-up history. */
export function AiChecksBilling({ projectId }: { projectId: string }) {
  const { isAuthenticated } = useConvexAuthReadiness();
  const summary = useQuery(api.aiChecks.summary, isAuthenticated ? { projectId: projectId as Id<"projects"> } : "skip");
  const setAlerts = useMutation(api.aiChecks.setAlerts);
  const { canAdmin, known } = useProjectAccess(projectId);
  const [forSale, setForSale] = useState<boolean | null>(AI_CHECKS_ON_SALE ? null : false);
  useEffect(() => {
    if (!AI_CHECKS_ON_SALE) return;
    let shown = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // After a no the page asks again, so the buttons come back without a reload.
    const ask = () => void readForSale().then((value) => {
      if (!shown) return;
      setForSale(value);
      if (!value) timer = setTimeout(ask, ASK_AGAIN_MS);
    });
    ask();
    return () => { shown = false; clearTimeout(timer); };
  }, []);
  if (!summary || !known) return <div className="h-96 w-full animate-pulse border border-[#262C35] bg-[#0E1115]" />;
  // Checks are sold only on the cloud. A self-hosted copy runs them on its own model key.
  if (summary.planTier === SELF_HOSTED_TIER) return null;
  return <AiChecksBillingView canAdmin={canAdmin} summary={summary} projectId={projectId} forSale={forSale} onAlertsChange={(alerts) => setAlerts({ projectId: projectId as Id<"projects">, alerts })} />;
}

export function AiChecksBillingView({ canAdmin = true, summary, projectId, forSale, onAlertsChange }: { canAdmin?: boolean; summary: AiCheckSummary; projectId: string; /** Null while it is being checked. */ forSale: boolean | null; onAlertsChange?: (alerts: boolean) => Promise<unknown> }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const paid = summary.planTier === "pro" || summary.planTier === "team";
  // While nothing can be bought, a level that is already running can still be lowered or stopped.
  const levels = AI_CHECK_LEVELS.filter((level) => forSale !== false || level <= summary.level);
  const { limit, used, ownLeft, fill, status } = aiCheckStatus(summary);
  // Nothing about buying is shown while sales are off, apart from a running level, so it can be lowered or stopped.
  const shop = AI_CHECKS_ON_SALE || forSale !== false;
  const peak = Math.max(1, ...summary.days.map((day) => day.judge + day.tests));

  async function buy(key: string, body: { pack: string } | { level: number }) {
    setBusy(key);
    setError(null);
    try {
      const url = await requestAiChecks(projectId, body);
      if (url) window.location.assign(url);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Checkout is unavailable right now.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section id="ai-checks" className="scroll-mt-24 border border-[#262C35] bg-[#0E1115] p-6" aria-label="AI checks">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className={label}>AI checks on Uncoil&apos;s model · {summary.monthlyLimit !== null ? "this month" : "today"}</div>
          <div className="mt-3 flex items-baseline gap-3 font-mono">
            <span className="text-4xl text-[#E6E9EE]">{n(used)}</span>
            <span className="text-[12px] text-[#8B93A1]">{limit === null ? "used, no limit on this plan" : `of ${n(limit)} included`}</span>
          </div>
        </div>
        <span className={`px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.15em] ${status === "Paused" || status === "Using top-ups" ? "bg-[#F4D44D] text-[#0B0D10]" : "border border-[#262C35] text-[#E6E9EE]"}`}>{status}</span>
      </div>

      {limit !== null ? (
        <div className="relative mt-6 h-4 border border-[#262C35] bg-[#0B0D10]" role="meter" aria-valuemin={0} aria-valuemax={limit} aria-valuenow={Math.min(used, limit)} aria-label={`${n(used)} of ${n(limit)} AI checks used`}>
          <div className={`absolute inset-y-0 left-0 ${fill >= 80 ? "bg-[#F4D44D]" : "bg-[#E6E9EE]"}`} style={{ width: `${fill}%` }} />
          <div className="absolute -inset-y-1 left-[80%] w-px bg-[#6B7380]" />
        </div>
      ) : null}

      {!summary.aiOn ? (
        <p className="mt-4 text-sm text-[#E6E9EE]">
          Uncoil&apos;s AI is off for this project, so no checks are used. An owner or admin can <Link href={`/dashboard/${projectId}/settings/llm-connections`} className="underline">turn it on in Project settings</Link>.
        </p>
      ) : null}

      {summary.aiPaused ? (
        <p className="mt-4 text-sm text-[#E6E9EE]">
          {summary.aiPaused === "account" ? "Uncoil's AI is paused until the 1st: this account has used its share for the month, counted over all projects of the same owner." : "Uncoil's AI is paused until the 1st: we have reached the most we spend on it in a month. That's our limit, not yours."} No checks are used meanwhile, and top-ups stay on your account. <Link href={`/dashboard/${projectId}/settings/llm-connections`} className="underline">Add your own AI key</Link> to carry on now.
        </p>
      ) : null}

      {summary.returnsPaused ? (
        <p className="mt-4 text-sm text-[#E6E9EE]">
          We have given back as many failed AI calls as we can today. Until midnight UTC, a call that times out or comes back empty uses a check.
        </p>
      ) : null}

      <dl className="mt-6 grid gap-px border border-[#262C35] bg-[#262C35] sm:grid-flow-col sm:auto-cols-fr">
        {[
          ["Left on your plan", ownLeft === null ? "No limit" : n(ownLeft)],
          ...(shop || summary.topupChecksLeft ? [["Top-up checks left", n(summary.topupChecksLeft)]] : []),
          [summary.monthlyLimit !== null ? "Resets" : "Free checks reset", summary.monthlyLimit !== null ? "1st of next month, UTC" : "Midnight UTC"],
        ].map(([term, value]) => (
          <div key={term} className="bg-[#0E1115] p-4">
            <dt className={label}>{term}</dt>
            <dd className="mt-2 font-mono text-lg text-[#E6E9EE]">{value}</dd>
          </div>
        ))}
      </dl>

      {forSale === false && AI_CHECKS_ON_SALE ? (
        <p role="status" className="mt-6 border border-[#F4D44D] p-3 text-sm text-[#E6E9EE]">
          Uncoil&apos;s AI isn&apos;t answering right now, so AI checks can&apos;t be bought. That&apos;s a problem on our side, not your limit.
        </p>
      ) : null}

      {!canAdmin ? <RoleNote need="admin" className="mt-6" /> : shop || summary.level > 0 ? <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <div>
          <label htmlFor="ai-check-level" className={label}>Monthly AI check level</label>
          {paid && levels.length < 2 ? (
            <p className="mt-2 font-mono text-[11px] text-[#8B93A1]">None, plan only</p>
          ) : paid ? (
            <select id="ai-check-level" value={summary.level} disabled={busy !== null} onChange={(event) => buy("level", { level: Number(event.target.value) })} className="mt-2 block w-full border border-[#262C35] bg-[#0B0D10] p-2.5 font-mono text-[12px] text-[#E6E9EE]">
              {levels.map((level) => <option key={level} value={level}>{level === 0 ? "None, plan only" : `+${n(level)} a month · ${dollars(AI_CHECK_LEVEL_PRICES[level])}/mo`}</option>)}
            </select>
          ) : (
            <p className="mt-2 font-mono text-[11px] text-[#8B93A1]">Monthly levels come with Pro or Team. <Link href={`/dashboard/${projectId}/billing`} className="text-[#E6E9EE] underline">See plans</Link></p>
          )}
          <p className="mt-2 font-mono text-[11px] leading-relaxed text-[#8B93A1]">Paid up front each month. {shop ? "A higher level is charged in full and starts once paid; a lower one" : "A lower level"} applies right away with no refund.</p>
        </div>
        {shop ? <div>
          <div className={label}>Top up, one-time</div>
          {forSale === false ? <p className="mt-2 font-mono text-[11px] text-[#8B93A1]">Not available right now.</p> : <div className="mt-2 grid grid-cols-3 gap-2">
            {AI_CHECK_PACKS.map((pack) => (
              <button key={pack.id} type="button" disabled={busy !== null || forSale === null} onClick={() => buy(pack.id, { pack: pack.id })} className="border border-[#262C35] p-2.5 text-left font-mono transition-colors hover:border-[#F4D44D] disabled:opacity-50">
                <span className="block text-[13px] text-[#E6E9EE]">{n(pack.checks)}</span>
                <span className="block text-[11px] text-[#8B93A1]">{busy === pack.id ? "Opening…" : dollars(pack.priceCents)}</span>
              </button>
            ))}
          </div>}
          <p className="mt-2 font-mono text-[11px] leading-relaxed text-[#8B93A1]">Used after your plan&apos;s checks. Good for 12 months. No auto top-up.</p>
        </div> : null}
      </div> : null}
      {error ? <p role="alert" className="mt-3 font-mono text-[11px] text-[#F4D44D]">{error}</p> : null}

      <div className="mt-8">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className={label}>Last 30 days</div>
          <div className="font-mono text-[10px] text-[#8B93A1]"><span className="mr-1 inline-block size-2 bg-[#E6E9EE]" />AI judges<span className="ml-3 mr-1 inline-block size-2 bg-[#6B7380]" />Test runs</div>
        </div>
        <div className="mt-3 flex h-24 items-end gap-[3px] border-b border-[#262C35]" role="img" aria-label={`AI checks per day over the last 30 days, highest ${n(peak)}`}>
          {summary.days.map((day) => (
            <div key={day.day} title={`${day.day}: ${n(day.judge)} AI judge, ${n(day.tests)} test run`} className="flex h-full flex-1 flex-col justify-end">
              <div className="bg-[#E6E9EE]" style={{ height: `${(day.judge / peak) * 100}%` }} />
              <div className="bg-[#6B7380]" style={{ height: `${(day.tests / peak) * 100}%` }} />
            </div>
          ))}
        </div>
      </div>

      {shop || summary.topups.length ? <div className="mt-8">
        <div className={label}>Top-up history</div>
        {summary.topups.length === 0 ? <p className="mt-2 font-mono text-[11px] text-[#8B93A1]">No top-ups yet.</p> : (
          <table className="mt-2 w-full font-mono text-[11px] text-[#E6E9EE]">
            <thead className="text-left text-[#8B93A1]"><tr><th className="py-1.5 font-normal">Bought</th><th className="font-normal">Checks</th><th className="font-normal">Left</th><th className="font-normal">Expires</th></tr></thead>
            <tbody>
              {summary.topups.map((topup) => (
                <tr key={`${topup.createdAt}-${topup.checks}`} className={`border-t border-[#262C35] ${topup.expired ? "text-[#6B7380]" : ""}`}>
                  <td className="py-1.5">{date(topup.createdAt)}</td><td>{n(topup.checks)}</td><td>{topup.expired ? "Expired" : n(topup.remaining)}</td><td>{date(topup.expiresAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div> : null}

      {paid && canAdmin ? (
        <label className="mt-6 flex items-center gap-2 font-mono text-[11px] text-[#E6E9EE]">
          <input type="checkbox" defaultChecked={summary.alerts} disabled={!onAlertsChange} onChange={(event) => onAlertsChange?.(event.target.checked).catch(() => setError("Could not save the email setting."))} className="size-3.5 accent-[#F4D44D]" />
          Email the project owner at 80% of this month&apos;s AI checks and when they run out
        </label>
      ) : null}

      <p className="mt-4 font-mono text-[11px] leading-relaxed text-[#8B93A1]">
        {shop ? "" : "AI checks aren't for sale right now, and the ones you have stay yours. "}Never billed after use: when everything is used, AI checks pause. Your own AI key runs unlimited checks with no charge from Uncoil: <Link href={`/dashboard/${projectId}/settings/llm-connections`} className="text-[#E6E9EE] underline">add a key</Link>.
      </p>
    </section>
  );
}
