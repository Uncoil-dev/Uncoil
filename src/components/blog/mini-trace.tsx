"use client";

import { useId, useState, type KeyboardEvent } from "react";
import { Minus, Plus, RotateCcw } from "lucide-react";

export type TraceSpan = {
  id: string;
  name: string;
  type: string;
  parent?: string;
  start: number;
  end: number;
  cost?: number;
  status?: string;
  note?: string;
  /** Extra schema fields this span carries, shown as written when the span is opened. */
  fields?: Record<string, string | number>;
};
type Row = TraceSpan & { depth: number };

/** Spans in call-tree order (each parent followed by its children, by start time), with their depth. */
export function treeRows(spans: readonly TraceSpan[]): Row[] {
  const ids = new Set(spans.map((s) => s.id));
  const kids = (parent?: string) => spans.filter((s) => (parent ? s.parent === parent : !s.parent || !ids.has(s.parent))).sort((a, b) => a.start - b.start);
  const out: Row[] = [];
  const walk = (parent: string | undefined, depth: number) => {
    for (const s of kids(parent)) {
      out.push({ ...s, depth });
      walk(s.id, depth + 1);
    }
  };
  walk(undefined, 0);
  return out;
}

/** The visible window after zooming by `factor` around `focus`, kept inside [0, total]. */
export function zoomWindow(total: number, [a, b]: readonly [number, number], factor: number, focus: number): [number, number] {
  const width = Math.min(total, Math.max(total / 16, (b - a) * factor));
  let start = focus - width / 2;
  start = Math.max(0, Math.min(total - width, start));
  return [start, start + width];
}

const seconds = (v: number) => (Math.abs(v) < 1 ? `${Math.round(v * 1000)} ms` : `${v.toFixed(Math.abs(v) < 10 ? 2 : 1)} s`);
const failed = (s: TraceSpan) => !!s.status && s.status !== "ok";
const GLYPH: Record<string, string> = { agent: "◆", model_call: "◇", tool_call: "▸", retrieval: "▤" };

/**
 * A small trace viewer in the dark of the product: the span tree beside a shared timeline, a
 * minimap with the zoomed window, zoom buttons, and a side panel with the fields of the span last
 * pointed at. A clicked span is pinned, and pointing at another shows how far from it it started.
 */
export function MiniTrace({ title, caption, note, spans }: { title: string; caption?: string; note?: string; spans: TraceSpan[] }) {
  const rows = treeRows(spans);
  const t0 = rows.length ? Math.min(...rows.map((r) => r.start)) : 0;
  const total = (rows.length ? Math.max(...rows.map((r) => r.end)) : 1) - t0 || 1;
  // The panel shows the span last pointed at or focused, and stays on it when the pointer leaves.
  // Clicking a span pins it, and then every other span shows how far from it it started.
  const firstFail = rows.findIndex(failed);
  const [sel, setSel] = useState(firstFail >= 0 ? firstFail : 0);
  const [pin, setPin] = useState<number | null>(null);
  const [view, setView] = useState<[number, number]>([0, total]);
  const id = useId();
  const cost = rows.reduce((a, r) => a + (r.cost ?? 0), 0);
  const bad = rows.filter(failed).length;
  const span = rows[sel] ?? null;
  const [a, b] = view;
  const pos = (t: number) => ((t - t0 - a) / (b - a)) * 100;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => a + f * (b - a));
  const anchor = pin === null ? span : rows[pin];
  const focus = anchor ? (anchor.start + anchor.end) / 2 - t0 : (a + b) / 2;
  const zoomed = b - a < total - 1e-9;

  const pick = (i: number) => {
    setSel(i);
    document.getElementById(`${id}-${i}`)?.focus();
  };
  const onKey = (e: KeyboardEvent) => {
    const next = e.key === "ArrowDown" ? sel + 1 : e.key === "ArrowUp" ? sel - 1 : e.key === "Home" ? 0 : e.key === "End" ? rows.length - 1 : null;
    if (e.key === "Escape") setPin(null);
    if (next === null) return;
    e.preventDefault();
    pick(Math.max(0, Math.min(rows.length - 1, next)));
  };

  const delta = pin !== null && sel !== pin && span ? span.start - rows[pin].start : null;
  const tool = "inline-flex size-8 items-center justify-center border border-[#eceae3]/25 text-[#eceae3]/80 transition-colors hover:enabled:border-[#eceae3] hover:enabled:text-[#eceae3] disabled:opacity-30 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f4d44d]";

  return (
    <figure className="blog-wide not-prose my-14 text-[#090909]">
      <div className="border-2 border-[#090909] bg-[#0c0c0b] text-[#eceae3] shadow-[8px_8px_0_0_#f4d44d]">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-[#eceae3]/15 px-4 py-3 font-mono text-[11px] md:px-5">
          <p className="m-0 font-semibold">{title}</p>
          <span className={`ml-auto ${bad ? "text-[#f4d44d]" : "text-[#eceae3]/60"}`}>
            {bad ? `${bad} failed span${bad > 1 ? "s" : ""}` : "Completed"} · {seconds(total)} · ${cost.toFixed(4)}
          </span>
        </div>

        {/* Minimap: every span at full width, with the zoomed window drawn over it. */}
        <div aria-hidden="true" className="relative mx-4 my-2 h-7 border border-[#eceae3]/15 md:mx-5">
          {rows.map((r, i) => (
            <span key={r.id} className={`absolute h-[3px] ${i === sel ? "bg-[#f4d44d]" : failed(r) ? "bg-[#eceae3]/35" : "bg-[#eceae3]/60"}`} style={{ left: `${((r.start - t0) / total) * 100}%`, width: `${Math.max(0.6, ((r.end - r.start) / total) * 100)}%`, top: `${3 + (i / Math.max(1, rows.length - 1)) * 18}px` }} />
          ))}
          {zoomed ? <span className="absolute inset-y-0 border-x-2 border-[#f4d44d] bg-[#f4d44d]/10 transition-[left,width] duration-300" style={{ left: `${(a / total) * 100}%`, width: `${((b - a) / total) * 100}%` }} /> : null}
        </div>

        <div className="flex">
          <div className="min-w-0 flex-1">
            <div className="grid grid-cols-[minmax(0,8.5rem)_minmax(0,1fr)] border-y border-[#eceae3]/15 md:grid-cols-[minmax(0,13rem)_minmax(0,1fr)]">
              <div className="flex items-center gap-1.5 border-r border-[#eceae3]/15 px-3 py-1.5">
                <button type="button" className={tool} onClick={() => setView(zoomWindow(total, view, 2, focus))} disabled={!zoomed} aria-label="Zoom out"><Minus className="size-3.5" aria-hidden="true" /></button>
                <button type="button" className={tool} onClick={() => setView([0, total])} disabled={!zoomed} aria-label="Show the whole run"><RotateCcw className="size-3.5" aria-hidden="true" /></button>
                <button type="button" className={tool} onClick={() => setView(zoomWindow(total, view, 0.5, focus))} disabled={b - a <= total / 16 + 1e-9} aria-label={span ? `Zoom in on ${span.name}` : "Zoom in"}><Plus className="size-3.5" aria-hidden="true" /></button>
              </div>
              <div aria-hidden="true" className="relative font-mono text-[10px] text-[#eceae3]/50">
                {ticks.map((t, i) => (
                  <span key={i} className={`absolute top-1/2 -translate-y-1/2 whitespace-nowrap ${i === 4 ? "-translate-x-full pr-2" : i > 0 ? "-translate-x-1/2" : "pl-2"}`} style={{ left: `${i * 25}%` }}>{seconds(t)}</span>
                ))}
              </div>
            </div>
            <ol role="listbox" aria-label={`${title}: spans. Pick one to open its fields.`} aria-activedescendant={`${id}-${sel}`} className="m-0 list-none p-0 py-1" onKeyDown={onKey}>
              {rows.map((r, i) => {
                const on = i === sel;
                const pinned = i === pin;
                const x = pos(r.start);
                const w = ((r.end - r.start) / (b - a)) * 100;
                return (
                  <li key={r.id} className="contents">
                    <button
                      id={`${id}-${i}`}
                      type="button"
                      role="option"
                      aria-selected={on}
                      tabIndex={on ? 0 : -1}
                      onClick={() => {
                        setSel(i);
                        setPin(pinned ? null : i);
                      }}
                      onMouseEnter={() => setSel(i)}
                      onFocus={() => setSel(i)}
                      aria-label={`${r.name}, ${r.type}, ${seconds(r.end - r.start)}${failed(r) ? `, ${r.status}` : ""}${pinned ? ", measuring from here" : ""}`}
                      className={`grid w-full grid-cols-[minmax(0,8.5rem)_minmax(0,1fr)] text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#f4d44d] md:grid-cols-[minmax(0,13rem)_minmax(0,1fr)] ${on ? "bg-[#eceae3]/[0.08]" : "hover:bg-[#eceae3]/[0.04]"}`}
                    >
                      <span className="flex min-w-0 items-center gap-2 border-r border-[#eceae3]/15 py-2 pr-3 font-mono text-[11px]" style={{ paddingLeft: `${0.75 + r.depth * 0.8}rem` }}>
                        <span aria-hidden="true" className={on || pinned ? "text-[#f4d44d]" : "text-[#eceae3]/50"}>{GLYPH[r.type] ?? "·"}</span>
                        <span className="truncate">{r.name}</span>
                        <span className="ml-auto hidden shrink-0 text-[#eceae3]/45 md:inline">{seconds(r.end - r.start)}</span>
                      </span>
                      <span className="relative block overflow-hidden py-2">
                        <span
                          className={`absolute top-1/2 h-3.5 min-w-1 -translate-y-1/2 transition-[left,width,background-color] duration-300 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none ${
                            pinned ? "bg-[#f4d44d] outline-2 outline-offset-2 outline-[#f4d44d]" : on ? "bg-[#f4d44d]" : failed(r) ? "border border-[#eceae3]/70 bg-[repeating-linear-gradient(135deg,#eceae3_0_2px,transparent_2px_6px)]" : "bg-[#eceae3]/75"
                          }`}
                          style={{ left: `${x}%`, width: `${w}%` }}
                        />
                        {on && delta !== null ? (
                          <span className="absolute top-1/2 -translate-y-1/2 whitespace-nowrap bg-[#eceae3] px-1.5 py-0.5 font-mono text-[10px] text-[#090909]" style={{ left: `min(calc(${Math.max(0, x + w)}% + 6px), calc(100% - 7rem))` }}>
                            {delta >= 0 ? "+" : "−"}{seconds(Math.abs(delta))} {delta >= 0 ? "after" : "before"}
                          </span>
                        ) : null}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </div>

          <aside aria-label={span ? `Fields of ${span.name}` : "Span fields"} className="hidden w-[17rem] shrink-0 border-l border-[#eceae3]/15 md:block">
            <Stacked rows={rows} sel={sel} />
          </aside>
        </div>
        <div className="border-t border-[#eceae3]/15 md:hidden">
          <Stacked rows={rows} sel={sel} />
        </div>
        <p className="m-0 border-t border-[#eceae3]/15 px-4 py-2.5 font-mono text-[10px] uppercase tracking-[0.14em] text-[#eceae3]/50 md:px-5">
          {pin === null ? "Point at a span to read its fields · click one to measure from it" : `Measuring from ${rows[pin].name} · click it again to let go`}
        </p>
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

/**
 * Every span's fields stacked in one grid cell, with only the picked one shown, so the panel is as
 * tall as the longest span all the time and nothing on the page moves when another span is picked.
 */
function Stacked({ rows, sel }: { rows: readonly Row[]; sel: number }) {
  return (
    <div className="grid">
      {rows.map((r, i) => (
        <div key={r.id} aria-hidden={i !== sel} className={`col-start-1 row-start-1 ${i === sel ? "visible" : "invisible"}`}>
          <SpanFields span={r} live={i === sel} />
        </div>
      ))}
    </div>
  );
}

/** One span's fields as the schema writes them, plus the note on why they matter. */
function SpanFields({ span, live }: { span: Row; live: boolean }) {
  const fields: [string, string][] = [
    ["span_id", span.id],
    ["parent_span_id", span.parent ?? "null"],
    ["type", span.type],
    ["duration_ms", String(Math.round((span.end - span.start) * 1000))],
    ["status", span.status ?? "ok"],
    ...(span.cost === undefined ? [] : ([["cost_usd", span.cost.toFixed(4)]] as [string, string][])),
    ...Object.entries(span.fields ?? {}).map(([k, v]) => [k, String(v)] as [string, string]),
  ];
  return (
    <div aria-live={live ? "polite" : undefined}>
      <div className="flex items-center gap-2 border-b border-[#eceae3]/15 px-4 py-2.5">
        <p className="m-0 truncate font-mono text-[12px] font-semibold">{span.name}</p>
        <span className="ml-auto shrink-0 font-mono text-[10px] text-[#eceae3]/50">{span.type}</span>
      </div>
      <dl className="m-0 px-4 py-2 font-mono text-[11px]">
        {fields.map(([k, v]) => (
          <div key={k} className="flex gap-3 py-1">
            <dt className="shrink-0 text-[#eceae3]/50">{k}</dt>
            <dd className={`m-0 ml-auto min-w-0 break-all text-right ${(k === "status" && failed(span)) || k === "retry_of" ? "text-[#f4d44d]" : ""}`}>{v}</dd>
          </div>
        ))}
      </dl>
      {span.note ? <p className="m-0 border-t border-[#eceae3]/15 px-4 py-3 text-[13px] leading-relaxed text-[#eceae3]/80">{span.note}</p> : null}
    </div>
  );
}
