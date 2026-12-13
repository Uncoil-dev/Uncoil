"use client";

import { useState } from "react";
import { treeRows, type TraceSpan } from "./mini-trace";

type Group = { key: string; label: string };

/**
 * One set of spans shown twice: without a linking field they are a flat list of unrelated events;
 * with it they fall into place, as a call tree (by parent) or as groups (by a shared key).
 */
export function FieldToggle({ title, field, mode = "tree", spans, groups, without, withField }: {
  title: string;
  field: string;
  mode?: "tree" | "group";
  spans: (TraceSpan & { group?: string })[];
  groups?: Group[];
  without: string;
  withField: string;
}) {
  const [on, setOn] = useState(true);
  const tree = treeRows(spans);
  const flat = [...spans].sort((a, b) => a.start - b.start).map((s) => ({ ...s, depth: 0 }));
  const rows = on && mode === "tree" ? tree : flat;

  return (
    <figure className="not-prose my-12 border-2 border-[#090909] bg-[#eceae3] text-[#090909] shadow-[8px_8px_0_0_#090909]">
      <div className="flex flex-wrap items-center gap-3 border-b-2 border-[#090909] px-5 py-3">
        <p className="m-0 font-[family-name:var(--font-geist-pixel-square)] text-[1.25rem] leading-none tracking-[-0.04em]">{title}</p>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          onClick={() => setOn(!on)}
          className="ml-auto flex min-h-9 items-center gap-2.5 border-2 border-[#090909] px-3 font-mono text-[10px] uppercase tracking-[0.14em] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909]"
        >
          <span aria-hidden="true" className={`relative h-3.5 w-7 border-2 border-[#090909] transition-colors duration-300 ${on ? "bg-[#f4d44d]" : ""}`}>
            <span className={`absolute top-0 size-2.5 bg-[#090909] transition-[left] duration-300 ease-[cubic-bezier(0.23,1,0.32,1)] ${on ? "left-[calc(100%-10px)]" : "left-0"}`} />
          </span>
          {field}
        </button>
      </div>

      {on && mode === "group" && groups ? (
        <div className="space-y-3 p-5">
          {groups.map((g) => {
            const items = flat.filter((s) => s.group === g.key);
            return (
              <div key={g.key} className="border-2 border-[#090909]">
                <p className="m-0 flex justify-between border-b-2 border-[#090909] bg-[#090909] px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-[#eceae3]">
                  <span>{g.label}</span>
                  <span className="text-[#eceae3]/60">{items.length} {items.length === 1 ? "run" : "runs"}</span>
                </p>
                <ul className="m-0 list-none p-0">
                  {items.map((s) => <Item key={s.id} span={s} />)}
                </ul>
              </div>
            );
          })}
        </div>
      ) : (
        <ul className="m-0 list-none p-5">
          {rows.map((s) => <Item key={s.id} span={s} depth={s.depth} />)}
        </ul>
      )}

      <p className="m-0 border-t-2 border-[#090909] px-5 py-3 text-[15px] leading-relaxed" aria-live="polite">
        <span className="mr-2 font-mono text-[10px] uppercase tracking-[0.16em] text-[#090909]/55">{on ? "With" : "Without"} {field}</span>
        {on ? withField : without}
      </p>
    </figure>
  );
}

function Item({ span, depth = 0 }: { span: TraceSpan; depth?: number }) {
  const bad = !!span.status && span.status !== "ok";
  return (
    <li className="flex items-center gap-2.5 py-1 font-mono text-[12px] transition-[padding] duration-500 ease-[cubic-bezier(0.23,1,0.32,1)]" style={{ paddingLeft: `${depth * 1.4}rem` }}>
      {depth > 0 ? <span aria-hidden="true" className="-ml-3 text-[#090909]/40">└</span> : null}
      <span aria-hidden="true" className={`size-2 shrink-0 border-2 border-[#090909] ${bad ? "bg-[#090909]" : ""}`} />
      <span className="truncate">{span.name}</span>
      <span className="ml-auto shrink-0 text-[10px] uppercase tracking-[0.12em] text-[#090909]/50">{span.type}{bad ? ` · ${span.status}` : ""}</span>
    </li>
  );
}
