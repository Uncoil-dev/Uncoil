"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { Eyebrow } from "../eyebrow";
import { KIT, SPRITE, spritePaths } from "../kit";
import { LABEL, WRAP } from "../ui";
import { useCell } from "../use-grid";

export type On = "ink" | "cream";

/** One homepage section on its ground (night ink or morning cream), opened with the numbered rule every chapter uses. */
export function Ground({ id, on, n, label, children }: { id: string; on: On; n: string; label: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className={`px-5 py-16 md:px-10 md:py-24 ${on === "ink" ? "bg-[#090909] text-[#eceae3]" : "bg-[#eceae3] text-[#090909]"}`}>
      <div className={WRAP}>
        <Eyebrow n={n} on={on}>{label}</Eyebrow>
        <div className="mt-8 md:mt-10">{children}</div>
      </div>
    </section>
  );
}

/** A 2px ruled box with a hard offset shadow. `hot` puts the yellow shadow under the one box that carries the section. */
export function boxClass(on: On, hot = false) {
  const line = on === "ink" ? "border-[#eceae3]" : "border-[#090909]";
  const shadow = hot ? "shadow-[6px_6px_0_0_#f4d44d]" : on === "ink" ? "shadow-[6px_6px_0_0_#eceae3]" : "shadow-[6px_6px_0_0_#090909]";
  return `border-2 ${line} ${shadow}`;
}

/** A sprite from the page's pixel set, drawn on the page grid; `ink` swaps cream for near-black on the morning ground. */
export function Pixel({ rows, ink = false }: { rows: readonly string[]; ink?: boolean }) {
  const cell = useCell();
  const { cream, yellow } = spritePaths(rows);
  return (
    <svg viewBox={`0 0 ${SPRITE} ${SPRITE}`} width={SPRITE * cell} height={SPRITE * cell} shapeRendering="crispEdges" className={`shrink-0 ${ink ? "text-[#090909]" : "text-[#eceae3]"}`} aria-hidden="true">
      <path d={cream} fill="currentColor" />
      <path d={yellow} fill="#f4d44d" />
    </svg>
  );
}

export const kitSprite = (id: string) => KIT.find((k) => k.id === id)!.sprite;

/** The small underlined link a section ends on. */
export function Go({ href, on, children }: { href: string; on: On; children: ReactNode }) {
  const tone = on === "ink" ? "hover:text-[#f4d44d] focus-visible:outline-[#eceae3]" : "hover:text-black/60 focus-visible:outline-[#090909]";
  return (
    <Link href={href} className={`group inline-flex min-h-11 items-center gap-2 underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 ${tone} ${LABEL}`}>
      {children} <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-1" aria-hidden="true" />
    </Link>
  );
}

/** The figure caption under a visual: what it is and that it is example data. */
export function Fig({ n, on, note = "Example data", children }: { n: number; on: On; note?: string; children: ReactNode }) {
  return (
    <p className={`mt-5 flex justify-between gap-4 ${LABEL} ${on === "ink" ? "text-[#eceae3]/60" : "text-[#090909]/60"}`}>
      <span>Fig. {n} · {children}</span>
      <span>{note}</span>
    </p>
  );
}

/** Two sprites the shared set lacks: a cost cap on a meter and a power switch. */
export const CAP_SPRITE = [
  "............",
  "..........y.",
  "..........y.",
  ".#########y.",
  ".#######.#y.",
  ".#######.#y.",
  ".#######.#y.",
  ".#########y.",
  "..........y.",
  "..........y.",
  "............",
  "............",
] as const;
export const KILL_SPRITE = [
  "............",
  ".....yy.....",
  ".....yy.....",
  "..#..yy..#..",
  ".##..yy..##.",
  "##........##",
  "##........##",
  "##........##",
  ".##......##.",
  "..##....##..",
  "...######...",
  "............",
] as const;
