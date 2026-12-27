"use client";

import { siteHref } from "@/lib/app-links";
import Link from "next/link";
import { useEffect, useState, useSyncExternalStore, type ComponentProps, type ReactNode } from "react";
import { ArrowUpRight } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { PaperGround } from "@/components/marketing/home/paper";
import { DarkField } from "@/components/marketing/home/rounds/dark-field";
import { dissolveCells } from "@/components/marketing/home/seam";
import { useCalm } from "@/components/marketing/home/use-calm";
import { getAvailableRegions, getRegionForHostname, getUncoilRegion, type UncoilRegionId } from "@/lib/regions";
import styles from "./auth-scene-shell.module.css";

const noSubscribe = () => () => {};

/** The region the page was served from; the host is only known in the browser. */
function useRegionId(): UncoilRegionId {
  return useSyncExternalStore(
    noSubscribe,
    () => getRegionForHostname(window.location.host) ?? getUncoilRegion().id,
    () => getUncoilRegion().id,
  );
}

/** Depth of the dissolving edge, in 12px squares, and how many squares run along it before it repeats. */
export const EDGE_DEPTH = 8;
export const EDGE_LENGTH = 96;
const CELL = 12;

/**
 * The squares of the edge where the paper breaks up into the dark side, as the homepage's dissolve
 * seams do: `depth` steps from the paper (0) to the dark side (depth - 1), which is always solid.
 * `accent` marks a few loose squares on the ragged edge that are drawn yellow, like the logo's bars.
 */
export function edgeCells(p: number, seed = 3): { at: number; along: number; accent: boolean }[] {
  const grid = dissolveCells(p, seed, EDGE_LENGTH, EDGE_DEPTH);
  const out: { at: number; along: number; accent: boolean }[] = [];
  grid.forEach((row, at) =>
    row.forEach((on, along) => {
      if (on) out.push({ at, along, accent: at > 0 && at < EDGE_DEPTH - 2 && !grid[at - 1][along] && (along * 13 + at * 7 + seed) % 19 === 0 });
    }),
  );
  return out;
}

/** Grows the edge once when the page opens, then holds still. */
function useEdge() {
  const calm = useCalm();
  const [p, setP] = useState(0.3);
  useEffect(() => {
    if (calm) return;
    const timers = [0.45, 0.55, 0.65, 0.72].map((v, i) => window.setTimeout(() => setP(v), 120 * (i + 1)));
    return () => timers.forEach(window.clearTimeout);
  }, [calm]);
  return calm ? 0.72 : p;
}

/** The dark side's edge: on wide screens it runs down its left side, on phones across its top. */
function DissolveEdge({ side }: { side: "left" | "top" }) {
  const cells = edgeCells(useEdge());
  const across = side === "left";
  const w = (across ? EDGE_DEPTH : EDGE_LENGTH) * CELL;
  const h = (across ? EDGE_LENGTH : EDGE_DEPTH) * CELL;
  const rect = (c: (typeof cells)[number]) => ({ x: (across ? c.at : c.along) * CELL, y: (across ? c.along : c.at) * CELL });
  const svg = (fill: string, pick: (c: (typeof cells)[number]) => boolean) =>
    `<svg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}' shape-rendering='crispEdges'><g fill='${fill}'>${cells
      .filter(pick)
      .map((c) => `<rect x='${rect(c).x}' y='${rect(c).y}' width='${CELL}' height='${CELL}'/>`)
      .join("")}</g></svg>`;
  const layer = (s: string) => `url("data:image/svg+xml,${encodeURIComponent(s)}")`;
  return (
    <span
      aria-hidden="true"
      className={`pointer-events-none absolute ${across ? "right-full top-0 hidden h-full lg:block" : "bottom-full left-0 w-full lg:hidden"}`}
      style={{
        width: across ? w : undefined,
        height: across ? undefined : h,
        backgroundImage: `${layer(svg("#f4d44d", (c) => c.accent))}, ${layer(svg("#090909", (c) => !c.accent))}`,
        backgroundRepeat: across ? "repeat-y" : "repeat-x",
        backgroundPosition: across ? "right top" : "left bottom",
      }}
    />
  );
}

/**
 * The frame both sign-in and sign-up sit in, drawn from the homepage's parts: the drafting paper
 * on the left with the logo, a pixel headline whose period carries a hard shadow and the form in a
 * ruled box; on the right (below on phones) the dark side, which breaks into the paper in loose
 * pixels like the homepage's dissolve seams. Presentation only; the form passed in does all of the
 * signing in.
 */
export function AuthFrame({
  next,
  marks,
  title,
  line,
  form,
  aside,
  asideLabel,
}: {
  next: "sign-in" | "sign-up";
  marks: NonNullable<ComponentProps<typeof PaperGround>["marks"]>;
  title: string;
  line: string;
  form: ReactNode;
  aside: ReactNode;
  asideLabel: string;
}) {
  const region = getUncoilRegion(useRegionId());
  const link = "inline-flex min-h-11 items-center gap-2 hover:text-[#090909] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909]";
  return (
    <PaperGround marks={marks} className="min-h-svh overflow-y-clip selection:bg-[#090909] selection:text-[#f4d44d]">
      <main className="lg:grid lg:min-h-svh lg:grid-cols-[minmax(480px,44%)_1fr]">
        <section className="flex flex-col px-5 pb-12 pt-4 sm:px-8 lg:min-h-svh lg:py-5 lg:pl-12 lg:pr-28 laptop:py-3 xl:pl-16">
          <div className="mx-auto flex w-full max-w-[460px] flex-wrap items-center justify-between gap-x-6 font-mono text-[11px] uppercase tracking-[0.14em] text-[#090909]/70">
            <Link href={siteHref("/")} aria-label="Uncoil home" className="inline-flex min-h-11 items-center focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#090909]">
              <BrandLogo tone="light" />
            </Link>
            <span className="flex items-center gap-5">
              {getAvailableRegions().length > 1 ? (
                <Link href={siteHref(`/cloud?next=/${next}`)} className={link}>
                  {region.shortName} · Change
                </Link>
              ) : (
                <span>{region.shortName}</span>
              )}
              <Link href={process.env.NEXT_PUBLIC_MARKETING_ORIGIN || "https://www.uncoil.dev"} className={link}>
                Site <ArrowUpRight className="size-3.5" aria-hidden="true" />
              </Link>
            </span>
          </div>

          <div className="flex flex-1 flex-col justify-center pt-8 lg:pt-6 laptop:pt-4">
            <div className="mx-auto w-full max-w-[460px]">
              <h1 className="font-pixel text-[clamp(2.6rem,4.4vw,4.25rem)] normal-case leading-[0.88] tracking-[-0.07em] text-balance">
                {title}
                <span className="text-[#f4d44d] [text-shadow:3px_3px_0_#090909]">.</span>
              </h1>
              <p className="mt-3 max-w-[40ch] text-base leading-7 text-[#090909]/75 laptop:mt-2 laptop:max-w-none laptop:text-[15px] laptop:leading-6">{line}</p>
              <div className={`${styles.form} mt-6 border-2 border-[#090909] bg-[#eceae3] p-5 shadow-[8px_8px_0_0_#090909] sm:p-7 laptop:mt-3 laptop:px-5 laptop:py-4`}>{form}</div>
            </div>
          </div>
        </section>

        <aside aria-label={asideLabel} className="relative isolate mt-20 bg-[#090909] text-[#eceae3] lg:sticky lg:top-0 lg:mt-0 lg:h-svh">
          <DissolveEdge side="left" />
          <DissolveEdge side="top" />
          <span aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
            <DarkField edges="both" />
          </span>
          <div className="relative flex h-full flex-col overflow-hidden px-6 pb-12 pt-6 sm:px-10 lg:justify-center-safe lg:py-10 lg:pl-14 lg:pr-0 laptop:py-5 xl:pl-20">{aside}</div>
        </aside>
      </main>
    </PaperGround>
  );
}
