"use client";

import Link from "next/link";
import { createContext, useContext, type ReactNode } from "react";
import { motion } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { KIT, SPRITE, spritePaths } from "../kit";
import { WRAP } from "../ui";
import { useCell } from "../use-grid";

/** The one heading size for every section: 28px on a phone, 44px on a desktop, in sans. */
export const HEAD = "font-sans text-[28px] font-semibold leading-[1.1] tracking-[-0.03em] text-balance md:text-[44px]";
/** Body text: sans, full contrast. */
export const TEXT = "font-sans text-[17px] leading-[1.6] md:text-lg md:leading-8";
/** Small mono label, used once per section for the figure caption. */
export const LABEL = "font-mono text-[11px] uppercase tracking-[0.14em]";

/** The yellow highlighter on the one or two words of a heading that carry the point. */
export function Mark({ children }: { children: ReactNode }) {
  return <mark className="bg-[#f4d44d] px-[0.15em] text-[#090909] [box-decoration-break:clone]">{children}</mark>;
}

export type On = "ink" | "cream";
export type Layout = "split" | "flip" | "stack" | "center";
const OnCtx = createContext<On>("ink");

/**
 * One section: a heading, one short paragraph, one link and one picture. The ground is night (ink) or morning (cream);
 * `split` puts the picture beside the text, `flip` mirrors that, `stack` puts it under the text across the full width and
 * `center` centres both. `art` is a sprite drawn large above the heading.
 */
export function Section({ id, on = "ink", layout = "split", art, title, text, href, link, children }: { id: string; on?: On; layout?: Layout; art?: readonly string[]; title: ReactNode; text: ReactNode; href: string; link: string; children: ReactNode }) {
  const ink = on === "ink";
  const grid = layout === "split" ? "lg:grid-cols-[minmax(0,0.7fr)_minmax(0,1.3fr)] lg:items-center lg:gap-14" : layout === "flip" ? "lg:grid-cols-[minmax(0,1.3fr)_minmax(0,0.7fr)] lg:items-center lg:gap-14" : "";
  const copy = layout === "stack" ? "max-w-[34rem]" : layout === "center" ? "mx-auto max-w-[36rem] text-center" : "";
  return (
    <OnCtx.Provider value={on}>
      <section id={id} aria-labelledby={`${id}-title`} className={`px-5 py-[60px] md:px-10 ${ink ? "bg-[#090909] text-[#eceae3]" : "bg-[#eceae3] text-[#090909]"}`}>
        <motion.div initial={{ opacity: 0, y: 14 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, amount: 0.15 }} transition={{ duration: 0.5, ease: [0.23, 1, 0.32, 1] }} className={`${WRAP} grid gap-10 ${grid}`}>
          <div className={`${copy} ${layout === "flip" ? "lg:order-2" : ""}`}>
            {art ? <div className={`mb-6 ${layout === "center" ? "flex justify-center" : ""}`}><Pixel rows={art} size={2} /></div> : null}
            <h2 id={`${id}-title`} className={HEAD}>{title}</h2>
            <p className={`mt-5 max-w-[32rem] ${TEXT} ${layout === "center" ? "mx-auto" : ""}`}>{text}</p>
            <Link href={href} className={`group mt-5 inline-flex min-h-11 items-center gap-2 font-sans text-base font-medium underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 ${ink ? "hover:text-[#f4d44d] focus-visible:outline-[#eceae3]" : "hover:text-black/60 focus-visible:outline-[#090909]"}`}>
              {link} <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
            </Link>
          </div>
          <div className={`min-w-0 ${layout === "center" ? "mx-auto w-full max-w-[52rem]" : ""}`}>{children}</div>
        </motion.div>
      </section>
    </OnCtx.Provider>
  );
}

/** The one frame every picture sits in: 2px cream box, hard offset shadow, square corners, a small mono title bar. */
export function Frame({ title, meta, children, className = "" }: { title: string; meta?: string; children: ReactNode; className?: string }) {
  const on = useContext(OnCtx);
  return (
    <figure className={`min-w-0 border-2 bg-[#090909] text-[#eceae3] ${on === "ink" ? "border-[#eceae3] shadow-[6px_6px_0_0_rgb(236_234_227/0.3)]" : "border-[#090909] shadow-[6px_6px_0_0_#090909]"} ${className}`}>
      <figcaption className={`flex justify-between gap-4 border-b-2 border-[#eceae3] px-4 py-2.5 ${LABEL}`}>
        <span className="truncate">{title}</span>
        {meta ? <span className="shrink-0 text-[#eceae3]/70">{meta}</span> : null}
      </figcaption>
      <OnCtx.Provider value="ink"><div className="p-4 md:p-5">{children}</div></OnCtx.Provider>
    </figure>
  );
}

/** What a picture is and whether the data in it is real: the one caption under a frame. */
export function Fig({ children, note = "Example data" }: { children: ReactNode; note?: string }) {
  const on = useContext(OnCtx);
  return (
    <p className={`mt-5 flex justify-between gap-4 ${on === "ink" ? "text-[#eceae3]/65" : "text-[#090909]/70"} ${LABEL}`}>
      <span>{children}</span>
      <span className="shrink-0">{note}</span>
    </p>
  );
}

/** A sprite from the page's pixel set drawn in cream on the page grid. */
export function Pixel({ rows, size = 1 }: { rows: readonly string[]; size?: number }) {
  const cell = useCell() * size;
  const on = useContext(OnCtx);
  const { cream, yellow } = spritePaths(rows);
  return (
    <svg viewBox={`0 0 ${SPRITE} ${SPRITE}`} width={SPRITE * cell} height={SPRITE * cell} shapeRendering="crispEdges" className={`shrink-0 ${on === "ink" ? "text-[#eceae3]" : "text-[#090909]"}`} aria-hidden="true">
      <path d={cream} fill="currentColor" />
      <path d={yellow} fill="#f4d44d" />
    </svg>
  );
}

export const kitSprite = (id: string) => KIT.find((k) => k.id === id)!.sprite;

/** A sprite the shared set lacks: a power switch. */
export const KILL_SPRITE = [
  "............",
  ".....##.....",
  ".....##.....",
  "..#..##..#..",
  ".##..##..##.",
  "##........##",
  "##........##",
  "##........##",
  ".##......##.",
  "..##....##..",
  "...######...",
  "............",
] as const;

/** A cost cap on a meter. */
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
