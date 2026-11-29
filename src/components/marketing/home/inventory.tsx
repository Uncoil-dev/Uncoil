"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { appHref } from "@/lib/app-links";
import { KIT, SPRITE, spritePaths, type KitItem } from "./kit";
import { Eyebrow } from "./eyebrow";
import { KIT_LINKS, isAppPath } from "./links";
import { AFTER_EYEBROW, H2, LABEL, SECTION, WRAP } from "./ui";
import { useCell } from "./use-grid";

/** The four things a buyer asks about first; the story above already shows loops and cost. */
const PICKS: readonly { id: string; line: string }[] = [
  { id: "steps", line: "Input, output, model, tokens, cost and latency for every model and tool call." },
  { id: "alerts", line: "On Pro, alerts on failed runs, spend and slow runs, by email or Slack." },
  { id: "secrets", line: "The SDKs strip common key, token, JWT and password patterns before anything is sent." },
  { id: "search", line: "Filter runs by status, cost, latency or tokens. Exclude with a minus." },
];

/** An item sprite on the page grid, inked in the card's text colour so it inverts with the card: one sprite pixel is one page cell. */
function Sprite({ item, cell }: { item: KitItem; cell: number }) {
  const { cream, yellow } = spritePaths(item.sprite);
  return (
    <svg viewBox={`0 0 ${SPRITE} ${SPRITE}`} width={SPRITE * cell} height={SPRITE * cell} shapeRendering="crispEdges" className="shrink-0" aria-hidden="true">
      <path d={cream} fill="currentColor" />
      <path d={yellow} fill="#f4d44d" />
    </svg>
  );
}

/** What you get, cut to the four things that earn their place, each a sprite and one line. */
export function Inventory() {
  const cell = useCell();
  return (
    <section id="kit" className={`scroll-mt-16 bg-[#eceae3] text-[#090909] ${SECTION}`} aria-labelledby="mix-kit-title">
      <div className={WRAP}>
        <Eyebrow n="04" on="cream">What you get</Eyebrow>
        <div className={`${AFTER_EYEBROW} grid gap-10 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.4fr)] lg:gap-14`}>
          <h2 id="mix-kit-title" className={`max-w-[14ch] ${H2}`}>Built for reading agent runs.</h2>
          <ul className="grid gap-4 sm:grid-cols-2">
            {PICKS.map(({ id, line }) => {
              const item = KIT.find((k) => k.id === id)!;
              const { href, label } = KIT_LINKS[id];
              return (
                <li key={id}>
                  <Link
                    href={isAppPath(href) ? appHref(href) : href}
                    className="group/card flex h-full min-h-11 flex-col border-2 border-[#090909] p-5 transition-colors duration-200 hover:bg-[#090909] hover:text-[#eceae3] focus-visible:bg-[#090909] focus-visible:text-[#eceae3] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909]"
                  >
                    <span className="flex items-start gap-5">
                      <Sprite item={item} cell={cell} />
                      <span className="min-w-0">
                        <h3 className="font-pixel text-[clamp(1.4rem,2vw,1.85rem)] leading-none tracking-[-0.05em]">{item.title}</h3>
                        <span className="mt-2 block text-[15px] leading-6 opacity-75">{line}</span>
                      </span>
                    </span>
                    <span className={`mt-auto flex items-center gap-2 pt-5 ${LABEL}`}>
                      <span className="group-hover/card:text-[#f4d44d] group-focus-visible/card:text-[#f4d44d]">{label}</span>
                      <ArrowRight className="size-3.5 transition-transform group-hover/card:translate-x-1 group-hover/card:text-[#f4d44d] group-focus-visible/card:text-[#f4d44d]" aria-hidden="true" />
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </section>
  );
}
