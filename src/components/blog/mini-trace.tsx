"use client";

import { useId, useState, type KeyboardEvent } from "react";

export type TraceSpan = { id: string; name: string; type: string; parent?: string; start: number; end: number; cost?: number; status?: string; note?: string };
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

const seconds = (v: number) => (v < 1 ? `${Math.round(v * 1000)} ms` : `${v.toFixed(v < 10 ? 2 : 1)} s`);
const failed = (s: TraceSpan) => !!s.status && s.status !== "ok";

/** A small trace viewer: one row per span on a shared timeline; pick a span (click or arrow keys) to read its fields. */
export function MiniTrace({ title, caption, note, spans }: { title: string; caption?: string; note?: string; spans: TraceSpan[] }) {
  const rows = treeRows(spans);
  const t0 = Math.min(...rows.map((r) => r.start));
  const total = Math.max(...rows.map((r) => r.end)) - t0 || 1;
  const firstFail = rows.findIndex(failed);
  const [sel, setSel] = useState(firstFail >= 0 ? firstFail : 0);
  const id = useId();
  const span = rows[sel];
  const cost = rows.reduce((a, r) => a + (r.cost ?? 0), 0);
  const ticks = [0, 0.25, 0.5, 0.75, 1];

  const onKey = (e: KeyboardEvent) => {
    const next = e.key === "ArrowDown" ? sel + 1 : e.key === "ArrowUp" ? sel - 1 : e.key === "Home" ? 0 : e.key === "End" ? rows.length - 1 : null;
    if (next === null) return;
    e.preventDefault();
    const i = Math.max(0, Math.min(rows.length - 1, next));
    setSel(i);
    document.getElementById(`${id}-${i}`)?.focus();
  };

  if (!span) return null;
  return (
    <figure className="blog-wide not-prose my-14 border-2 border-[#090909] bg-[#eceae3] text-[#090909] shadow-[8px_8px_0_0_#090909]">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b-2 border-[#090909] px-4 py-3 font-mono text-[10px] uppercase tracking-[0.14em] md:px-6">
        <p className="m-0 font-[family-name:var(--font-geist-pixel-square)] text-[1.35rem] normal-case leading-none tracking-[-0.04em]">{title}</p>
        <span className="ml-auto text-[#090909]/60">{rows.length} spans · {seconds(total)} · ${cost.toFixed(4)}</span>
      </div>

      <div className="grid grid-cols-[minmax(0,9.5rem)_minmax(0,1fr)] md:grid-cols-[minmax(0,15rem)_minmax(0,1fr)]">
        <div aria-hidden="true" className="h-7 border-b border-r-2 border-[#090909]/15 border-r-[#090909]" />
        <div aria-hidden="true" className="relative h-7 border-b border-[#090909]/15 font-mono text-[10px] text-[#090909]/55">
          {ticks.map((t) => (
            <span key={t} className={`absolute top-1.5 whitespace-nowrap ${t === 1 ? "-translate-x-full pr-2" : t > 0 ? "-translate-x-1/2" : "pl-2"}`} style={{ left: `${t * 100}%` }}>{seconds(t * total)}</span>
          ))}
        </div>
        <ol role="listbox" aria-label={`${title}: spans`} aria-activedescendant={`${id}-${sel}`} className="col-span-2 m-0 list-none p-0" onKeyDown={onKey}>
          {rows.map((r, i) => {
            const on = i === sel;
            const bad = failed(r);
            return (
              <li key={r.id} className="contents">
                <button
                  id={`${id}-${i}`}
                  type="button"
                  role="option"
                  aria-selected={on}
                  tabIndex={on ? 0 : -1}
                  onClick={() => setSel(i)}
                  aria-label={`${r.name}, ${r.type}, ${seconds(r.end - r.start)}${bad ? `, ${r.status}` : ""}`}
                  className={`group grid w-full grid-cols-[minmax(0,9.5rem)_minmax(0,1fr)] text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#090909] md:grid-cols-[minmax(0,15rem)_minmax(0,1fr)] ${on ? "bg-[#090909]/[0.06]" : "hover:bg-[#090909]/[0.03]"}`}
                >
                  <span className="flex min-w-0 items-center gap-2 border-r-2 border-[#090909] py-2 pr-3 font-mono text-[11px]" style={{ paddingLeft: `${0.75 + r.depth * 0.85}rem` }}>
                    <span aria-hidden="true" className={`size-2 shrink-0 border-2 border-[#090909] ${bad ? "bg-[#090909]" : ""}`} />
                    <span className="truncate">{r.name}</span>
                    <span className="ml-auto hidden shrink-0 text-[#090909]/55 md:inline">{seconds(r.end - r.start)}</span>
                  </span>
                  <span className="relative block py-2">
                    <span
                      className={`absolute top-1/2 h-3 min-w-1 -translate-y-1/2 border-2 border-[#090909] transition-colors duration-300 ${on ? "bg-[#f4d44d] shadow-[3px_3px_0_0_#090909]" : bad ? "bg-[repeating-linear-gradient(135deg,#090909_0_3px,transparent_3px_7px)]" : "bg-[#090909]"}`}
                      style={{ left: `${((r.start - t0) / total) * 100}%`, width: `${((r.end - r.start) / total) * 100}%` }}
                    />
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </div>

      <dl className="m-0 grid grid-cols-2 gap-px border-t-2 border-[#090909] bg-[#090909] font-mono text-[11px] md:grid-cols-5" aria-live="polite">
        {[
          ["Span", span.name],
          ["Type", span.type],
          ["Duration", seconds(span.end - span.start)],
          ["Cost", span.cost === undefined ? "—" : `$${span.cost.toFixed(4)}`],
          ["Status", span.status ?? "ok"],
        ].map(([k, v]) => (
          <div key={k} className="min-w-0 bg-[#eceae3] px-4 py-3">
            <dt className="text-[10px] uppercase tracking-[0.16em] text-[#090909]/55">{k}</dt>
            <dd className={`m-0 mt-1 truncate ${k === "Status" && failed(span) ? "font-semibold" : ""}`}>{v}</dd>
          </div>
        ))}
      </dl>
      {span.note ? <p className="m-0 border-t-2 border-[#090909] bg-[#090909] px-4 py-3 text-[14px] leading-relaxed text-[#eceae3] md:px-6">{span.note}</p> : null}
      {caption || note ? (
        <figcaption className="border-t-2 border-[#090909] px-4 py-3 text-[14px] leading-relaxed text-[#090909]/80 md:px-6">
          {caption}
          {note ? <span className="mt-1 block font-mono text-[10px] uppercase tracking-[0.16em] text-[#090909]/55">{note}</span> : null}
        </figcaption>
      ) : null}
    </figure>
  );
}
