"use client";

import type { ReactNode } from "react";

export const ago = (ms: number | string) => {
  const t = typeof ms === "number" ? ms : Date.parse(ms);
  const s = Math.max(0, Math.round((Date.now() - t) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
};
export const abs = (ms: number | string) => new Date(ms).toLocaleString();

/** Page-wide motion rules. Bars grow in once; people who prefer less motion get none. */
export function AdminStyles() {
  return (
    <style>{`
      @keyframes adm-grow { from { transform: scaleY(0); } to { transform: scaleY(1); } }
      @keyframes adm-rise { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
      @keyframes adm-blink { 50% { opacity: .25; } }
      .adm-bar { transform-origin: bottom; animation: adm-grow .7s cubic-bezier(.2,.8,.2,1) both; }
      .adm-rise { animation: adm-rise .5s ease both; }
      .adm-live { animation: adm-blink 1.6s steps(2) infinite; }
      .adm-dither { background-image: radial-gradient(currentColor 1px, transparent 1.2px); background-size: 4px 4px; }
      @media (prefers-reduced-motion: reduce) { .adm-bar, .adm-rise, .adm-live { animation: none; } }
    `}</style>
  );
}

/** Pixel-bar chart: one bar per day. The left bars dissolve into dots, like the Uncoil mark. */
export function PixelBars({
  values, marks, labels, height = 120, tone = "yellow", unit = "",
}: { values: number[]; marks?: number[]; labels: string[]; height?: number; tone?: "yellow" | "cream"; unit?: string }) {
  const max = Math.max(1, ...values);
  const fill = tone === "yellow" ? "bg-[#eceae3]" : "bg-[#eceae3]/70";
  return (
    <div>
      <div className="flex items-end gap-[3px]" style={{ height }} role="img" aria-label={`Bar chart, ${values.length} days. ${values.map((v, i) => `${labels[i]}: ${v}${unit}`).join(", ")}`}>
        {values.map((v, i) => {
          const h = Math.max(v ? 4 : 2, Math.round((v / max) * height));
          const bad = marks?.[i] ?? 0;
          const badH = v ? Math.round((bad / v) * h) : 0;
          return (
            <div key={i} className="group relative flex flex-1 flex-col justify-end" style={{ height }} title={`${labels[i]} · ${v}${unit}${bad ? ` · ${bad} failed` : ""}`}>
              <div className="adm-bar relative w-full" style={{ height: h, animationDelay: `${i * 35}ms` }}>
                <div className={`absolute inset-0 ${v ? fill : "bg-current opacity-20"}`} />
                {badH ? <div className="absolute inset-x-0 bottom-0 bg-[#ff6a5c]" style={{ height: badH }} /> : null}
              </div>
            </div>
          );
        })}
      </div>
      <div className="mt-2 flex justify-between font-mono text-[10px] uppercase tracking-wider opacity-70">
        <span>{labels[0]}</span><span>{labels[labels.length - 1]}</span>
      </div>
    </div>
  );
}

export function Panel({ title, hint, children, dark = true, className = "", right }: { title: string; hint?: string; children: ReactNode; dark?: boolean; className?: string; right?: ReactNode }) {
  return (
    <section className={`adm-rise border ${dark ? "border-[#eceae3]/10 bg-[#141414] text-[#eceae3]" : "border-[#eceae3]/10 bg-[#111111] text-[#eceae3]"} p-5 ${className}`}>
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h2 className="font-mono text-[11px] uppercase tracking-[0.18em] opacity-80">{title}</h2>
          {hint ? <p className="mt-1 text-[13px] opacity-70">{hint}</p> : null}
        </div>
        {right}
      </div>
      {children}
    </section>
  );
}

export function Tile({ label, value, sub, delay = 0 }: { label: string; value: ReactNode; sub?: string; delay?: number }) {
  return (
    <div className="adm-rise border border-[#eceae3]/10 bg-[#141414] p-4 text-[#eceae3]" style={{ animationDelay: `${delay}ms` }}>
      <div className="font-mono text-[10px] uppercase tracking-[0.18em] opacity-70">{label}</div>
      <div className="mt-2 font-sans text-4xl font-semibold leading-none tabular-nums text-[#eceae3]">{value}</div>
      {sub ? <div className="mt-2 font-mono text-[11px] opacity-70">{sub}</div> : null}
    </div>
  );
}

const tones = {
  ok: "border border-[#eceae3]/30 text-[#eceae3]",
  warn: "border border-[#eceae3]/70 text-[#eceae3]",
  bad: "border border-[#ff6a5c] text-[#ff6a5c]",
  mute: "border border-[#eceae3]/30 text-[#eceae3]/75",
  test: "border border-dashed border-[#eceae3]/60 text-[#eceae3]",
} as const;
export const pill = (text: string, tone: keyof typeof tones) => (
  <span className={`inline-block px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider ${tones[tone]}`}>{tone === "bad" ? "! " : ""}{text}</span>
);
export const mono = (v: ReactNode) => <span className="font-mono text-[12px]">{v}</span>;
export const dim = (v: ReactNode) => <span className="font-mono text-[12px] text-[#eceae3]/70">{v}</span>;

export function Table({ head, rows, empty }: { head: string[]; rows: ReactNode[][]; empty: string }) {
  return (
    <div className="overflow-x-auto border border-[#eceae3]/10 bg-[#111111]">
      <table className="w-full min-w-[420px] text-left text-[13px] tabular-nums text-[#eceae3]">
        <thead>
          <tr className="bg-[#1c1c1c] font-mono text-[10px] uppercase tracking-[0.16em] text-[#eceae3]/70">
            {head.map((h) => <th key={h} className="px-3 py-2.5 font-normal">{h}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-b border-[#eceae3]/10 last:border-0 odd:bg-[#eceae3]/[0.025] hover:bg-[#eceae3]/[0.08]">
              {r.map((c, j) => <td key={j} className="px-3 py-2.5 align-middle">{c}</td>)}
            </tr>
          ))}
          {rows.length === 0 ? <tr><td colSpan={head.length} className="px-3 py-10 text-center text-[#eceae3]/70">{empty}</td></tr> : null}
        </tbody>
      </table>
      {rows.length > 0 ? <p className="border-t border-[#eceae3]/10 px-3 py-2 font-mono text-[11px] text-[#eceae3]/65">{rows.length} {rows.length === 1 ? "row" : "rows"}</p> : null}
    </div>
  );
}
