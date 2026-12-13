"use client";

import { useEffect, useRef, useState } from "react";
import { Pause, Play, RotateCcw } from "lucide-react";
import { treeRows, type TraceSpan } from "./mini-trace";

const seconds = (v: number) => `${v.toFixed(2)} s`;

/**
 * A span as the trace holds it at time `t`: nothing before it starts, the fields known at start
 * while it runs, then everything once it ends. Returns null before the span starts.
 */
export function spanAt(span: TraceSpan, t: number): Record<string, string | number | null> | null {
  if (t < span.start) return null;
  const open: Record<string, string | number | null> = { span_id: span.id, parent_span_id: span.parent ?? null, type: span.type, name: span.name, started_at: span.start };
  if (t < span.end) return { ...open, status: "running" };
  return { ...open, ended_at: span.end, status: span.status ?? "ok", ...(span.cost === undefined ? {} : { cost_usd: span.cost }), ...(span.fields ?? {}) };
}

/**
 * Plays a run back and writes its trace as it goes: bars grow on the timeline while, beside them,
 * each span's record appears when it starts and fills in when it ends. Drag the scrubber to stop
 * at any moment and read exactly what the trace knew then.
 */
export function TraceReplay({ title, caption, note, spans }: { title: string; caption?: string; note?: string; spans: TraceSpan[] }) {
  const rows = treeRows(spans);
  const t0 = rows.length ? Math.min(...rows.map((r) => r.start)) : 0;
  const t1 = rows.length ? Math.max(...rows.map((r) => r.end)) : 1;
  const [t, setT] = useState(t0);
  const [playing, setPlaying] = useState(false);
  const last = useRef<number | null>(null);
  const log = useRef<HTMLPreElement>(null);

  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const tick = (now: number) => {
      const dt = last.current === null ? 0 : (now - last.current) / 1000;
      last.current = now;
      setT((v) => {
        const n = Math.min(t1, v + dt * 0.8);
        if (n >= t1) setPlaying(false);
        return n;
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      last.current = null;
    };
  }, [playing, t1]);

  const toggle = () => {
    if (t >= t1) setT(t0);
    setPlaying((p) => !p);
  };
  const records = rows.map((r) => ({ r, rec: spanAt(r, t) })).filter((x) => x.rec);
  const newest = records.reduce<string | null>((id, x) => {
    const at = x.rec!.status === "running" ? x.r.start : x.r.end;
    const best = id ? rows.find((r) => r.id === id)! : null;
    const bestAt = best ? (spanAt(best, t)!.status === "running" ? best.start : best.end) : -Infinity;
    return at >= bestAt ? x.r.id : id;
  }, null);
  const span = t1 - t0 || 1;

  // Keep the record being written in view inside the log, without moving the page.
  useEffect(() => {
    const box = log.current;
    const el = box?.querySelector<HTMLElement>("[data-newest]");
    if (!box || !el) return;
    if (el.offsetTop < box.scrollTop || el.offsetTop + el.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTo({ top: el.offsetTop - 16, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [newest]);
  const btn = "inline-flex size-10 shrink-0 items-center justify-center border-2 border-[#eceae3] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f4d44d]";

  return (
    <figure className="blog-wide not-prose my-14 text-[#090909]">
      <div className="border-2 border-[#090909] bg-[#0c0c0b] text-[#eceae3] shadow-[8px_8px_0_0_#f4d44d]">
        <div className="flex items-center gap-3 border-b border-[#eceae3]/15 px-4 py-3 md:px-5">
          <button type="button" onClick={toggle} aria-label={playing ? "Pause the run" : t >= t1 ? "Play the run again" : "Play the run"} className={`${btn} bg-[#f4d44d] text-[#090909] hover:bg-[#eceae3]`}>
            {playing ? <Pause className="size-4" aria-hidden="true" /> : t >= t1 ? <RotateCcw className="size-4" aria-hidden="true" /> : <Play className="size-4" aria-hidden="true" />}
          </button>
          <div className="min-w-0 flex-1">
            <p className="m-0 font-mono text-[11px] font-semibold">{title}</p>
            <input
              type="range"
              min={t0}
              max={t1}
              step={0.01}
              value={t}
              onChange={(e) => {
                setPlaying(false);
                setT(Number(e.target.value));
              }}
              aria-label="Moment in the run"
              aria-valuetext={seconds(t - t0)}
              className="mt-1.5 h-2 w-full cursor-pointer accent-[#f4d44d]"
            />
          </div>
          <span className="w-16 shrink-0 text-right font-mono text-[11px] tabular-nums text-[#eceae3]/70" aria-live="off">{seconds(t - t0)}</span>
        </div>

        <div className="grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <ol className="m-0 list-none border-b border-[#eceae3]/15 p-0 py-2 lg:border-b-0 lg:border-r" aria-label="Spans on the timeline">
            {rows.map((r) => {
              const grown = Math.max(0, Math.min(t, r.end) - r.start);
              const live = t >= r.start && t < r.end;
              const bad = r.status && r.status !== "ok" && t >= r.end;
              return (
                <li key={r.id} className="grid grid-cols-[minmax(0,8rem)_minmax(0,1fr)] items-center md:grid-cols-[minmax(0,11rem)_minmax(0,1fr)]">
                  <span className={`truncate py-1.5 pr-3 font-mono text-[11px] transition-colors ${t >= r.start ? "text-[#eceae3]" : "text-[#eceae3]/30"}`} style={{ paddingLeft: `${1 + r.depth * 0.75}rem` }}>{r.name}</span>
                  <span className="relative mr-4 block h-6 md:mr-5">
                    <span aria-hidden="true" className="absolute inset-y-[9px] border border-dashed border-[#eceae3]/15" style={{ left: `${((r.start - t0) / span) * 100}%`, width: `${((r.end - r.start) / span) * 100}%` }} />
                    <span
                      aria-hidden="true"
                      className={`absolute inset-y-[7px] ${live ? "bg-[#f4d44d]" : bad ? "bg-[repeating-linear-gradient(135deg,#eceae3_0_2px,transparent_2px_6px)]" : "bg-[#eceae3]/75"}`}
                      style={{ left: `${((r.start - t0) / span) * 100}%`, width: `${(grown / span) * 100}%` }}
                    />
                  </span>
                </li>
              );
            })}
          </ol>
          <pre ref={log} className="scroll-dark relative m-0 h-[22rem] overflow-auto p-4 font-mono text-[11.5px] leading-[1.6] md:p-5" aria-live={playing ? "off" : "polite"} aria-label="The trace as written so far">
            {records.length ? (
              records.map(({ r, rec }) => (
                <span key={r.id} data-newest={r.id === newest ? "" : undefined} className={`block border-l-2 pl-3 transition-colors duration-300 ${r.id === newest ? "border-[#f4d44d] text-[#eceae3]" : "border-transparent text-[#eceae3]/55"}`}>
                  {"{"}
                  {Object.entries(rec!).map(([k, v]) => (
                    <span key={k} className="block pl-4">
                      <span className="text-[#eceae3]/50">&quot;{k}&quot;</span>: <span className={k === "status" && v !== "ok" ? "text-[#f4d44d]" : ""}>{typeof v === "string" ? `"${v}"` : String(v)}</span>,
                    </span>
                  ))}
                  {"}"}
                </span>
              ))
            ) : (
              <span className="text-[#eceae3]/45">{"// Press play. Nothing is written until the first span starts."}</span>
            )}
          </pre>
        </div>
      </div>
      {caption || note ? (
        <figcaption className="mt-5 text-[14px] leading-relaxed text-[#090909]/80">
          {caption}
          {note ? <span className="mt-1 block font-mono text-[10px] uppercase tracking-[0.16em] text-[#090909]/55">{note}</span> : null}
        </figcaption>
      ) : null}
    </figure>
  );
}
