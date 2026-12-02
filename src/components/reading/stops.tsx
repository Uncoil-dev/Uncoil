"use client";

import { useState } from "react";
import { Icon } from "@/components/marketing/feature/feature-page";
import type { IconName } from "@/components/marketing/feature/feature-icons";
import { LABEL } from "@/components/marketing/home/ui";
import { PathStrip } from "@/components/marketing/pricing/path-strip";

export type Stop = { icon: IconName; label: string; title: string; body: string };

/**
 * A row of named boxes. With `caption` set the robot walks above them from one to the next and
 * the box it stands over is lit, and the caption under the row says so in plain words; without
 * it the row is still and a box lights when pointed at.
 */
export function Stops({ on, items, caption, carry = false }: { on: "ink" | "cream"; items: readonly Stop[]; caption?: string; carry?: boolean }) {
  const [at, setAt] = useState(-1);
  const n = items.length;
  const [line, lit] = on === "ink" ? ["border-[#eceae3]", "bg-[#eceae3] text-[#090909]"] : ["border-[#090909]", "bg-[#090909] text-[#eceae3]"];
  const hover = on === "ink" ? "hover:bg-[#eceae3] hover:text-[#090909]" : "hover:bg-[#090909] hover:text-[#eceae3]";
  return (
    <>
      {caption ? <PathStrip morning={on === "cream"} carry={carry} plain stops={items.map((_, i) => (i + 0.5) / n)} wait={3} onStop={setAt} className="h-[84px] overflow-hidden max-lg:hidden" /> : null}
      <ol className={`grid border-l-2 border-t-2 lg:grid-cols-3 ${line}`}>
        {items.map((item, i) => (
          <li key={item.title} className={`border-b-2 border-r-2 p-6 transition-colors duration-500 md:p-8 ${line} ${caption ? (i === at ? lit : "") : hover}`}>
            <span className="flex items-center gap-4">
              <Icon name={item.icon} size={48} />
              <span className={LABEL}>{item.label}</span>
            </span>
            <h3 className="mt-8 font-pixel text-[1.9rem] leading-[0.95] tracking-[-0.05em]">{item.title}</h3>
            <p className="mt-3 text-[15px] leading-6 opacity-75">{item.body}</p>
          </li>
        ))}
      </ol>
      {caption ? <p className="mt-4 text-[14px] opacity-70 max-lg:hidden">{caption}</p> : null}
    </>
  );
}
