"use client";

import { useId, useState } from "react";

export type ChartView = { label: string; values: number[][] };

/** Series fills: ink at falling strengths, so any number of series stays within the three site colors. */
const FILLS = ["#090909", "rgb(9 9 9 / 0.62)", "rgb(9 9 9 / 0.38)", "rgb(9 9 9 / 0.2)", "rgb(9 9 9 / 0.09)"];
const fillFor = (i: number) => FILLS[Math.min(i, FILLS.length - 1)];
const TICKS = [0, 20, 40, 60, 80, 100];

/** Each bar's values as whole percentages of that bar, largest-remainder rounded so every bar sums to exactly 100. */
export function shares(values: readonly number[]): number[] {
  const total = values.reduce((a, b) => a + Math.max(0, b), 0);
  if (!total) return values.map(() => 0);
  const raw = values.map((v) => (Math.max(0, v) / total) * 100);
  const out = raw.map(Math.floor);
  let left = 100 - out.reduce((a, b) => a + b, 0);
  raw
    .map((r, i) => ({ i, rest: r - Math.floor(r) }))
    .sort((a, b) => b.rest - a.rest)
    .forEach(({ i }) => {
      if (left > 0) {
        out[i] += 1;
        left -= 1;
      }
    });
  return out;
}

/** A 100% stacked bar chart: switch views, point at or tab to a bar to read every series' share. */
export function StackedChart({ title, caption, note, series, groups, views }: { title: string; caption?: string; note?: string; series: string[]; groups: string[]; views: ChartView[] }) {
  const [view, setView] = useState(0);
  const [bar, setBar] = useState<number | null>(null);
  const [pinned, setPinned] = useState<number | null>(null);
  const [pointed, setPointed] = useState<number | null>(null);
  const picked = pointed ?? pinned;
  const id = useId();
  const data = (views[view]?.values ?? []).map(shares);
  const shown = bar ?? -1;
  const left = shown < groups.length / 2;

  return (
    <figure className="blog-wide not-prose my-14 border-2 border-[#090909] bg-[#eceae3] p-5 text-[#090909] shadow-[8px_8px_0_0_#090909] md:p-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <p id={`${id}-t`} className="m-0 font-[family-name:var(--font-geist-pixel-square)] text-[clamp(1.4rem,3vw,2rem)] leading-none tracking-[-0.05em]">
          {title}
        </p>
        {views.length > 1 ? (
          <div role="tablist" aria-label="Chart view" className="flex border-2 border-[#090909]">
            {views.map((v, i) => (
              <button
                key={v.label}
                role="tab"
                type="button"
                aria-selected={i === view}
                onClick={() => setView(i)}
                className={`min-h-9 px-3 font-mono text-[10px] uppercase tracking-[0.16em] transition-colors duration-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${i === view ? "bg-[#090909] text-[#eceae3]" : "hover:bg-[#090909]/10"}`}
              >
                {v.label}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      <div className="relative mt-8 grid grid-cols-[2.5rem_minmax(0,1fr)]">
        <div aria-hidden="true" className="relative h-64 font-mono text-[10px] text-[#090909]/55 md:h-80">
          {TICKS.map((t) => (
            <span key={t} className="absolute right-2 -translate-y-1/2" style={{ bottom: `${t}%` }}>{t}%</span>
          ))}
        </div>
        <div className="relative h-64 border-b-2 border-l-2 border-[#090909] md:h-80" onMouseLeave={() => setBar(null)}>
          {TICKS.slice(1).map((t) => (
            <span key={t} aria-hidden="true" className="absolute inset-x-0 border-t border-dashed border-[#090909]/15" style={{ bottom: `${t}%` }} />
          ))}
          <ol className="absolute inset-0 m-0 flex list-none items-end gap-[3%] px-[2%]" aria-labelledby={`${id}-t`}>
            {data.map((parts, g) => (
              <li key={groups[g]} className="flex h-full min-w-0 flex-1">
                <button
                  type="button"
                  aria-label={`${groups[g]}: ${series.map((s, i) => `${s} ${parts[i]}%`).join(", ")}`}
                  onMouseEnter={() => setBar(g)}
                  onFocus={() => setBar(g)}
                  onBlur={() => setBar(null)}
                  className={`flex h-full w-full flex-col-reverse transition-opacity duration-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${bar !== null && bar !== g ? "opacity-35" : ""}`}
                >
                  {parts.map((p, i) => (
                    <span
                      key={series[i]}
                      className="block w-full border-t-2 border-[#eceae3] transition-[height,background-color] duration-500 ease-[cubic-bezier(0.23,1,0.32,1)] first:border-t-0"
                      style={{ height: `${p}%`, background: picked === i ? "#f4d44d" : fillFor(i) }}
                    />
                  ))}
                </button>
              </li>
            ))}
          </ol>
          {bar !== null ? (
          <div
            role="status"
            className={`pointer-events-none absolute top-3 z-10 w-52 bg-[#090909] p-3 font-mono text-[10px] uppercase tracking-[0.12em] text-[#eceae3] shadow-[4px_4px_0_0_#f4d44d] ${left ? "" : "-translate-x-full"}`}
            style={{ left: `${2 + ((shown + (left ? 1 : 0)) / Math.max(1, groups.length)) * 96}%` }}
          >
            <p className="m-0 mb-2 text-[#eceae3]/60">{groups[shown]}</p>
            <ul className="m-0 list-none space-y-1 p-0">
              {series.map((s, i) => (
                <li key={s} className={`flex items-center gap-2 ${picked === i ? "text-[#f4d44d]" : ""}`}>
                  <span aria-hidden="true" className="size-2.5 shrink-0 border border-[#eceae3]/40" style={{ background: picked === i ? "#f4d44d" : i === 0 ? "#eceae3" : `rgb(236 234 227 / ${0.75 - i * 0.18})` }} />
                  <span className="truncate">{s}</span>
                  <span className="ml-auto tabular-nums">{data[shown]?.[i] ?? 0}%</span>
                </li>
              ))}
            </ul>
          </div>
          ) : null}
        </div>
        <span />
        <ol aria-hidden="true" className="m-0 flex list-none gap-[3%] px-[2%] pt-2 font-mono text-[10px] uppercase tracking-[0.1em] text-[#090909]/60">
          {groups.map((g, i) => (
            <li key={g} className={`min-w-0 flex-1 truncate text-center ${i === shown ? "text-[#090909]" : ""}`}>
              <span className="md:hidden">{g.split(" ").pop()}</span>
              <span className="hidden md:inline">{g}</span>
            </li>
          ))}
        </ol>
      </div>

      <ul className="mt-6 flex list-none flex-wrap gap-2 p-0" aria-label="Highlight a series">
        {series.map((s, i) => (
          <li key={s}>
            <button
              type="button"
              aria-pressed={pinned === i}
              onClick={() => setPinned(pinned === i ? null : i)}
              onMouseEnter={() => setPointed(i)}
              onMouseLeave={() => setPointed(null)}
              className={`flex min-h-8 items-center gap-2 border-2 px-2.5 font-mono text-[10px] uppercase tracking-[0.14em] transition-colors duration-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${picked === i ? "border-[#090909] bg-[#f4d44d]" : "border-transparent hover:border-[#090909]"}`}
            >
              <span aria-hidden="true" className="size-2.5 border border-[#090909]" style={{ background: picked === i ? "#090909" : fillFor(i) }} />
              {s}
            </button>
          </li>
        ))}
      </ul>
      {caption || note ? (
        <figcaption className="mt-5 border-t-2 border-[#090909] pt-4 text-[15px] leading-relaxed text-[#090909]/80">
          {caption}
          {note ? <span className="mt-2 block font-mono text-[10px] uppercase tracking-[0.16em] text-[#090909]/55">{note}</span> : null}
        </figcaption>
      ) : null}
    </figure>
  );
}
