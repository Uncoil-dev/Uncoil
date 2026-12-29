"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PageTitle } from "@/components/dashboard/page-title";
import { RANGES, TimeRangePicker } from "@/components/dashboard/tracing/time-range-picker";
import { clearTimeWindow, withRememberedTimeRange, writeTimeRange } from "@/lib/dashboard-time-range";
import { compactNumber, formatCost, formatDuration } from "@/components/dashboard/tracing/format";
import { FailureRuns } from "./failure-runs";
import { FailuresError } from "./failures-error";
import { failureChart, failureImpactView, pendingNotice, type FailureSort } from "@/lib/failure-impact-view";
import type { FailureImpactRow, FailureRun, PendingLabels } from "@/lib/tinybird";
import { bucketStart } from "@/lib/time-series";

type Body = { from: number; to: number; types: FailureImpactRow[]; series: { bucket: string; failureType: string; runs: number }[]; runs?: FailureRun[]; pending?: PendingLabels; error?: string };
const LIVE_STORAGE = "uncoil.tracing.live";
const BASE_POLL_MS = 5_000, MAX_POLL_MS = 60_000, WAITING_POLL_MS = 10_000;
/** The date under each end of the chart, with the time when the columns are hours. Buckets are UTC. */
function axisLabel(bucket: string, chart: { bucket: string }[]) {
  const hours = chart.some((item) => !item.bucket.endsWith("00:00:00"));
  const day = new Date(bucketStart(bucket)).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  return hours ? `${day}, ${bucket.slice(11, 16)} UTC` : day;
}
/** Band looks for the chart: yellow and cream shades, told apart by fill patterns as well as tone. */
const BANDS = [
  "#F4D44D", "repeating-linear-gradient(45deg,#F4D44D 0 3px,#8A7420 3px 6px)", "#eceae3",
  "repeating-linear-gradient(-45deg,#eceae3 0 3px,#5E5C57 3px 6px)", "#8B93A1", "repeating-linear-gradient(0deg,#4A5260 0 2px,#262C35 2px 4px)",
];
const pct = (value: number) => `${Math.round(value * 100)}%`;
const trendLabel = (trend: number | null, sparse = false, runs = 0, previous = 0) =>
  trend === null ? "new" : sparse ? `${runs} vs ${previous}` : `${trend >= 0 ? "▲" : "▼"} ${Math.abs(Math.round(trend * 100))}%`;

export function FailuresExplorer({ projectId }: { projectId: string }) {
  const [range, setRange] = useState<string | null>(null);
  const [custom, setCustom] = useState<{ from: number; to: number } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [body, setBody] = useState<Body | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const [sort, setSort] = useState<FailureSort>("runs");
  const [picked, setPicked] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const last = useRef("");
  const busy = useRef(false);
  const latest = useRef(0);
  const waiting = useRef(false);

  // The range is read from the URL (or what was picked on another page) after the first render, so server and
  // client render the same markup.
  useEffect(() => {
    const timer = setTimeout(() => {
      const opened = withRememberedTimeRange(projectId, Object.fromEntries(new URLSearchParams(window.location.search)));
      const from = Number(opened.from), to = Number(opened.to);
      if (from > 0 && to > from) setCustom({ from, to });
      setRange(opened.range ?? "24h");
    }, 0);
    return () => clearTimeout(timer);
  }, [projectId]);
  useEffect(() => {
    if (!range) return;
    const params = new URLSearchParams(window.location.search);
    params.set("range", range);
    if (custom) { params.set("from", String(custom.from)); params.set("to", String(custom.to)); }
    else { params.delete("from"); params.delete("to"); }
    window.history.replaceState(null, "", `${window.location.pathname}?${params}`);
  }, [range, custom]);
  useEffect(() => {
    const timer = setTimeout(() => setPaused(window.localStorage.getItem(LIVE_STORAGE) === "paused"), 0);
    return () => clearTimeout(timer);
  }, []);

  const load = useCallback(async (quiet: boolean, signal?: AbortSignal) => {
    if (!range || (quiet && busy.current)) return false;
    busy.current = true;
    // Only the newest request may change the page: a slow answer for an older range is dropped.
    const id = ++latest.current;
    const to = custom?.to ?? Date.now();
    const from = custom?.from ?? to - (RANGES.find((item) => item.id === range)?.ms ?? 86_400_000);
    try {
      const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/failures?from=${from}&to=${to}`, { cache: "no-store", signal });
      const next = (await response.json()) as Body;
      if (id !== latest.current) return false;
      if (!response.ok) throw new Error(next.error ?? `Request failed (${response.status})`);
      // The window moves on every poll, so it does not count as a change: polling slows down while no run is added.
      const text = JSON.stringify({ ...next, from: 0, to: 0 });
      const changed = text !== last.current;
      last.current = text;
      setBody(next);
      waiting.current = Boolean(next.pending?.runs);
      setError(null);
      return changed;
    } catch (reason) {
      if (!signal?.aborted && id === latest.current) setError(reason instanceof Error ? reason.message : "Failure types are temporarily unavailable.");
      return false;
    } finally {
      if (!signal?.aborted && id === latest.current) busy.current = false;
    }
  }, [projectId, range, custom]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => void load(false, controller.signal), 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [load, reload]);

  useEffect(() => {
    if (paused || custom) return;
    let delay = BASE_POLL_MS, timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      if (document.visibilityState === "visible") delay = (await load(true)) ? BASE_POLL_MS : Math.min(delay * 2, waiting.current ? WAITING_POLL_MS : MAX_POLL_MS);
      timer = setTimeout(tick, delay);
    };
    timer = setTimeout(tick, delay);
    return () => clearTimeout(timer);
  }, [paused, custom, load]);

  const view = useMemo(() => failureImpactView(body?.types ?? [], sort), [body, sort]);
  const chart = useMemo(() => failureChart(body?.series ?? [], view.types, body ?? undefined), [body, view.types]);
  const notice = pendingNotice(body?.pending);
  const peak = Math.max(1, ...chart.map((bucket) => bucket.bands.reduce((sum, band) => sum + band.runs, 0)));
  const focus = view.types.find((type) => type.id === picked) ?? view.types[0];
  const bandIndex = new Map(chart[0]?.bands.map((band, i) => [band.id, i]) ?? []);

  return (
    <div className="flex min-h-svh flex-col bg-[#0B0D10] font-[family-name:var(--font-geist-sans)] text-[13px] text-[#E6E9EE]">
      <header className="flex flex-wrap items-center gap-2 border-b border-[#1F242C] px-4 py-2">
        <PageTitle>Failures</PageTitle>
        <span className="flex-1" />
        <TimeRangePicker range={range ?? "24h"} from={custom?.from} to={custom?.to} now={now}
          onPreset={(id) => { setNow(Date.now()); writeTimeRange(projectId, { range: id }); setCustom(null); setRange(id); }}
          onCustom={(from, to) => { const picked = { from, to: Math.min(to, Date.now()) }; writeTimeRange(projectId, { from: String(picked.from), to: String(picked.to) }); setCustom(picked); }}
          onReset={() => { clearTimeWindow(projectId); setCustom(null); }} />
        <button type="button" disabled={Boolean(custom)} aria-pressed={!paused && !custom} title={custom ? "A fixed time window does not update live" : paused ? "Resume live updates" : "Pause live updates"}
          onClick={() => { const next = !paused; setPaused(next); try { window.localStorage.setItem(LIVE_STORAGE, next ? "paused" : "live"); } catch {} }}
          className="flex h-7 max-sm:h-10 items-center gap-1.5 border border-[#262C35] px-2.5 text-xs text-[#C9CED6] hover:text-white disabled:opacity-50">
          <span aria-hidden="true" className={`size-1.5 rounded-full ${paused || custom ? "bg-[#6B7380]" : "animate-pulse bg-[#5BE3A0]"}`} />{paused || custom ? "Paused" : "Live"}
        </button>
        <button type="button" onClick={() => { setNow(Date.now()); setReload((n) => n + 1); }} className="h-7 max-sm:h-10 border border-[#262C35] px-2.5 text-xs text-[#C9CED6] hover:text-white">Refresh</button>
      </header>

      <main className="flex flex-1 flex-col gap-3 p-3 md:p-4">
        {error ? <FailuresError message={error} onRetry={() => { setNow(Date.now()); setReload((n) => n + 1); }} /> : null}
        {!body && !error ? <div role="status" aria-label="Loading failure types" className="h-48 animate-pulse bg-[#111418]" /> : null}

        {body && (view.allRuns || view.types.length) ? (
          <dl className="flex flex-wrap gap-x-8 gap-y-2 border-b border-[#1F242C] pb-3 font-mono text-xs">
            <div><dt className="text-[#6B7380]">Error rate</dt><dd className="text-sm">{pct(view.errorRate)} <span className="text-[#8B93A1]">({compactNumber(view.erroredRuns)} of {compactNumber(view.allRuns)} finished runs; runs that finished although a step failed are not counted)</span></dd></div>
            <div><dt className="text-[#6B7380]">Runs with a failure type</dt><dd className="text-sm">{compactNumber(view.failedRuns)} <span className="text-[#8B93A1]">({pct(view.failedShare)} of {compactNumber(view.allRuns)})</span></dd></div>
            <div><dt className="text-[#6B7380]">Finished although a step failed</dt><dd className="text-sm">{compactNumber(view.recoveredRuns)}</dd></div>
            <div><dt className="text-[#6B7380]">Spent on these runs</dt><dd className="text-sm">{formatCost(view.costUsd)} <span className="text-[#8B93A1]">({formatCost(view.wastedAfterFailureUsd)} after the failing step)</span></dd></div>
            <div><dt className="text-[#6B7380]">Against the period before</dt><dd className={`text-sm ${view.trend !== null && view.trend > 0 ? "text-[#FF8A8A]" : "text-[#5BE3A0]"}`}>{view.failedRuns || view.trend !== null ? trendLabel(view.trend, view.trendSparse, view.failedRuns, view.previousFailed) : "–"}</dd></div>
          </dl>
        ) : null}

        {notice && view.types.length ? (
          <p role="status" className="border border-[#262C35] bg-[#111418] px-3 py-2 text-[#8B93A1]"><span className="text-[#E6E9EE]">{notice.title}.</span> {notice.text}</p>
        ) : null}

        {body && !view.types.length ? (
          <div role="status" className="flex flex-col items-center gap-2 border border-dashed border-[#262C35] py-16 text-center">
            <p className="text-sm">{notice?.title ?? (view.allRuns ? "No failed runs in this window" : "No finished runs in this window")}</p>
            <p className="max-w-sm text-[#8B93A1]">{notice?.text ?? (view.allRuns ? "Every run that has finished in this window is checked. Try a longer range." : "A run shows here a few minutes after it ends. Until then, find it on the Tracing page.")}</p>
          </div>
        ) : null}

        {view.types.length ? (
          <>
            <figure aria-label="Failed runs over time by type" className="border border-[#1F242C] bg-[#0E1115] p-3">
              <div className="flex h-32 items-end gap-px border-b border-[#262C35]">
                {chart.map((bucket) => (
                  <div key={bucket.bucket} title={[`${bucket.bucket} UTC`, bucket.bands.filter((b) => b.runs).map((b) => `${b.name} ${b.runs}`).join(", ")].filter(Boolean).join(": ")}
                    className="flex min-w-0 flex-1 flex-col-reverse" style={{ height: `${(bucket.bands.reduce((sum, b) => sum + b.runs, 0) / peak) * 100}%` }}>
                    {bucket.bands.map((band, i) => band.runs ? <span key={band.id} style={{ flexGrow: band.runs, background: BANDS[i] }} /> : null)}
                  </div>
                ))}
              </div>
              {chart.length > 1 ? <div className="mt-1 flex justify-between font-mono text-[10px] text-[#6B7380]"><span>{axisLabel(chart[0].bucket, chart)}</span><span>{axisLabel(chart[chart.length - 1].bucket, chart)}</span></div> : null}
              <figcaption className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[#8B93A1]">
                {chart[0]?.bands.map((band, i) => <span key={band.id} className="flex items-center gap-1.5"><span aria-hidden="true" className="size-2.5" style={{ background: BANDS[i] }} />{band.name}</span>)}
              </figcaption>
            </figure>

            <div className="grid min-h-0 gap-3 lg:grid-cols-[2fr_3fr]">
              <section aria-label="Failure types" className="min-h-0 border border-[#1F242C] bg-[#0E1115]">
                <div className="flex items-center justify-between border-b border-[#1F242C] px-3 py-2 text-[11px] text-[#8B93A1]">
                  <span>Why runs failed</span>
                  <button type="button" onClick={() => setSort(sort === "runs" ? "cost" : "runs")} className="hover:text-white max-sm:min-h-10 max-sm:px-2">Sort by {sort === "runs" ? "cost" : "runs"}</button>
                </div>
                <ul>
                  {view.types.map((type) => (
                    <li key={type.id}>
                      <button type="button" aria-pressed={focus?.id === type.id} onClick={() => setPicked(type.id)}
                        className={`grid w-full grid-cols-[10px_minmax(0,1fr)_auto_auto] items-center gap-2 border-l-2 px-3 py-1.5 max-sm:min-h-12 text-left hover:bg-[#14181D] ${focus?.id === type.id ? "border-[#F4D44D] bg-[#14181D]" : "border-transparent"}`}>
                        <span aria-hidden="true" className="size-2.5" style={{ background: BANDS[bandIndex.get(type.id) ?? bandIndex.get("other") ?? 5] }} />
                        <span className="break-words sm:truncate">{type.name}{type.isNew ? <span className="ml-1.5 border border-[#F4D44D]/50 px-1 text-[10px] text-[#F4D44D]">New</span> : null}</span>
                        <span className="font-mono text-xs">{sort === "cost" ? formatCost(type.costUsd) : compactNumber(type.runs)} <span className="text-[#6B7380]">{pct(type.share)}</span></span>
                        <span className={`w-14 shrink-0 text-right font-mono text-[11px] ${type.trend !== null && type.trend > 0 ? "text-[#FF8A8A]" : "text-[#8B93A1]"}`}>{trendLabel(type.trend, type.trendSparse, type.runs, type.previousRuns)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>

              {focus ? (
                <section aria-label={`${focus.name} impact`} className="min-w-0 border border-[#1F242C] bg-[#0E1115] p-4">
                  <h2 aria-live="polite" className="font-[family-name:var(--font-geist-pixel)] text-xl uppercase tracking-tight text-[#F4D44D]">{focus.name}</h2>
                  <p className="mt-1 text-[#8B93A1]">{focus.definition}</p>
                  <dl className="mt-4 grid grid-cols-2 gap-px bg-[#1F242C] font-mono text-xs sm:grid-cols-3">
                    {[
                      ["Runs", `${compactNumber(focus.runs)}`, `${pct(focus.share)} of failed runs${focus.recovered ? `, ${focus.recovered} finished` : ""}`],
                      ["Users affected", focus.users ? compactNumber(focus.users) : "–", focus.users ? "distinct end users" : "no user ids sent"],
                      ["Frustrated", focus.replied ? `${focus.frustrated} of ${focus.replied}` : "–", focus.replied ? "runs where the user wrote again" : "no follow-up messages"],
                      ["Cost", formatCost(focus.costUsd), `${formatCost(focus.wastedAfterFailureUsd)} after the failing step`],
                      ["Time to fail", focus.avgTimeToFailMs ? formatDuration(focus.avgTimeToFailMs) : "–", "average, from the run's start"],
                      ["Trend", trendLabel(focus.trend, focus.trendSparse, focus.runs, focus.previousRuns), `${compactNumber(focus.previousRuns)} runs the period before`],
                    ].map(([label, value, note]) => (
                      <div key={label} className="bg-[#0E1115] p-3">
                        <dt className="text-[#6B7380]">{label}</dt>
                        <dd className="mt-1 text-lg text-[#E6E9EE]">{value}</dd>
                        <dd className="mt-0.5 font-[family-name:var(--font-geist-sans)] text-[11px] text-[#8B93A1]">{note}</dd>
                      </div>
                    ))}
                  </dl>
                  <FailureRuns key={focus.id} projectId={projectId} name={focus.name} total={focus.runs} now={body?.to ?? now} runs={(body?.runs ?? []).filter((run) => run.failureType === focus.id)} />
                  <p className="mt-4 text-[11px] text-[#6B7380]">Counts include classified runs, even when a retry succeeded. Recent traces can take a few minutes to appear.</p>
                </section>
              ) : null}
            </div>
          </>
        ) : null}
      </main>
    </div>
  );
}
