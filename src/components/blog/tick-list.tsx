"use client";

import { Children, isValidElement, useState, type ReactElement, type ReactNode } from "react";

/** The list items inside the tag's content (Markdoc gives a ul or ol of li elements). */
function itemsOf(children: ReactNode): ReactNode[] {
  const out: ReactNode[] = [];
  Children.forEach(children, (child) => {
    if (!isValidElement(child)) return;
    const el = child as ReactElement<{ children?: ReactNode }>;
    if (el.type === "li") out.push(el.props.children);
    else out.push(...itemsOf(el.props.children));
  });
  return out;
}

/** Strips a leading "[ ] " left over from task-list syntax, so plain and task lists both work. */
function clean(node: ReactNode): ReactNode {
  const parts = Children.toArray(node);
  if (typeof parts[0] === "string") parts[0] = parts[0].replace(/^\s*\[[ xX]?\]\s*/, "");
  return parts;
}

/** A checklist the reader can tick: a counter fills as items are checked, and the box turns yellow when all are done. */
export function TickList({ title, children }: { title: string; children: ReactNode }) {
  const items = itemsOf(children);
  const [done, setDone] = useState<boolean[]>(() => items.map(() => false));
  const count = done.filter(Boolean).length;
  const all = count === items.length && items.length > 0;

  return (
    <section aria-label={title} className={`not-prose my-12 border-2 border-[#090909] text-[#090909] shadow-[8px_8px_0_0_#090909] transition-colors duration-500 ${all ? "bg-[#f4d44d]" : "bg-[#eceae3]"}`}>
      <div className="flex items-center gap-4 border-b-2 border-[#090909] px-5 py-3">
        <p className="m-0 font-[family-name:var(--font-geist-pixel-square)] text-[1.35rem] leading-none tracking-[-0.04em]">{title}</p>
        <span className="ml-auto font-mono text-[10px] uppercase tracking-[0.16em]" aria-live="polite">{all ? "Ready to ship" : `${count} / ${items.length} ready`}</span>
      </div>
      <span aria-hidden="true" className="block h-1.5 bg-[#090909]/10">
        <span className="block h-full bg-[#090909] transition-[width] duration-500 ease-[cubic-bezier(0.23,1,0.32,1)]" style={{ width: `${items.length ? (count / items.length) * 100 : 0}%` }} />
      </span>
      <ul className="m-0 list-none p-0">
        {items.map((item, i) => (
          <li key={i} className="border-b border-[#090909]/15 last:border-b-0">
            <label className="flex cursor-pointer gap-4 px-5 py-3.5 text-[16px] leading-relaxed transition-colors duration-300 hover:bg-[#090909]/[0.04]">
              <input
                type="checkbox"
                checked={done[i] ?? false}
                onChange={() => setDone((d) => d.map((v, j) => (j === i ? !v : v)))}
                className="peer sr-only"
              />
              <span aria-hidden="true" className="mt-1 grid size-5 shrink-0 place-items-center border-2 border-[#090909] font-mono text-[12px] leading-none peer-checked:bg-[#090909] peer-checked:text-[#eceae3] peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[#090909]">
                {done[i] ? "✓" : ""}
              </span>
              <span className={done[i] ? "text-[#090909]/55" : ""}>{clean(item)}</span>
            </label>
          </li>
        ))}
      </ul>
    </section>
  );
}
