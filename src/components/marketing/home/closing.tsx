"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { appHref } from "@/lib/app-links";
import { CopyPromptButton } from "./copy-prompt";
import { MAIL } from "./founder";
import { BODY, LABEL, primary, secondary } from "./ui";
import { INK_GRID, InkMarks } from "./paper";
import { Band } from "./rounds/dark-field";
import { PICK_AGENTS, startLabel, startPath, type PickAgent } from "./closing-agents";

// The closing asks one thing: which agent are you running? Four cards, each with the way that kind
// of agent usually breaks and a six-step strip with the failure and its cause marked. Picking one
// turns the main button into "Start free with your <agent> agent".

/** Six small squares, one per step: the cause in yellow, step 06 (where it failed) in cream. */
function Strip({ cause, on }: { cause: number; on: boolean }) {
  return (
    <span aria-hidden="true" className="flex gap-1">
      {[1, 2, 3, 4, 5, 6].map((n) => (
        <span
          key={n}
          className={`size-3 ${n === cause ? "bg-[#f4d44d]" : n === 6 ? (on ? "bg-[#090909]" : "bg-[#eceae3]") : on ? "bg-[#090909]/20" : "bg-[#eceae3]/15"}`}
        />
      ))}
    </span>
  );
}

function Card({ a, on, pick }: { a: PickAgent; on: boolean; pick: () => void }) {
  return (
    <button
      type="button"
      onClick={pick}
      aria-pressed={on}
      className={`flex min-h-[200px] flex-col justify-between border-2 p-4 text-left md:min-h-[220px] md:p-5 transition-[background-color,border-color,color,transform,box-shadow] duration-200 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f4d44d] ${
        on
          ? "-translate-x-0.5 -translate-y-0.5 border-[#eceae3] bg-[#eceae3] text-[#090909] shadow-[8px_8px_0_0_#f4d44d]"
          : "border-[#eceae3]/25 bg-[#090909] text-[#eceae3] hover:border-[#eceae3]/60"
      }`}
    >
      <span>
        <span className={`${LABEL} ${on ? "text-[#090909]/60" : "text-[#eceae3]/50"}`}>{on ? "Your agent" : "Agent"}</span>
        <span className="mt-3 block font-pixel text-[clamp(1.9rem,2.6vw,2.5rem)] leading-none tracking-[-0.05em]">{a.name}</span>
        <span className={`mt-2 hidden text-[15px] leading-6 sm:block ${on ? "text-[#090909]/70" : "text-[#eceae3]/60"}`}>{a.does}</span>
      </span>
      <span className="mt-6 block">
        <Strip cause={a.cause} on={on} />
        <span className={`mt-3 block font-mono text-[12px] leading-5 ${on ? "text-[#090909]/80" : "text-[#eceae3]/55"}`}>Breaks when: {a.breaks}</span>
      </span>
    </button>
  );
}

export function Closing() {
  const [picked, setPicked] = useState<PickAgent>(PICK_AGENTS[0]);

  return (
    <section id="close" data-doc-grid="" style={INK_GRID} className="relative isolate z-10 overflow-x-clip px-5 pb-24 pt-16 text-[#eceae3] md:px-10 md:pb-32 md:pt-24" aria-labelledby="close-title">
      {/* The light sheets' drafting grid, grain and marks, drawn in cream; the footer below shares them. */}
      <InkMarks marks="close" />
      {/* One pixel band across the join with the footer: thickest on the join, thinning up into this
          section and down into the footer, so neither edge is a flat line. */}
      <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 -bottom-[132px] h-[264px] overflow-hidden">
        <Band at="mid" seed={13} rows={22} />
      </span>
      <div className="relative z-10 mx-auto w-full max-w-[1280px]">
        <div className="grid items-end gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-16">
          <h2 id="close-title" className="font-pixel text-[clamp(2.6rem,5.6vw,5.5rem)] leading-[0.88] tracking-[-0.07em]">
            Pick your agent<span className="text-[#f4d44d]">.</span>
            <span className="block text-[#eceae3]/45">See where it breaks.</span>
          </h2>
          <p className={`max-w-[30rem] text-[#eceae3]/75 ${BODY}`}>
            Every kind of agent breaks its own way. Uncoil records each step, marks the one that failed and keeps everything that led up to it.
          </p>
        </div>

        <div className="mt-10 grid grid-cols-2 gap-3 md:mt-14 md:gap-4 lg:grid-cols-4">
          {PICK_AGENTS.map((a) => (
            <Card key={a.id} a={a} on={a.id === picked.id} pick={() => setPicked(a)} />
          ))}
        </div>

        <div className="mt-12 flex flex-col items-start gap-4 sm:flex-row sm:flex-wrap sm:items-center md:mt-14">
          <Link href={appHref(startPath(picked))} className={primary("ink")} aria-live="polite">
            {startLabel(picked)} <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
          </Link>
          <CopyPromptButton wide label="Copy the setup prompt" className={secondary("ink")} />
        </div>
        {/* While there are no customers yet, the founder sets it up with you: the fastest real start. */}
        <a
          href={`mailto:${MAIL}?subject=${encodeURIComponent(`Set up Uncoil on my ${picked.name.toLowerCase()} agent`)}`}
          className="mt-6 inline-block text-[15px] text-[#eceae3]/65 underline decoration-[#eceae3]/30 underline-offset-4 hover:text-[#f4d44d] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f4d44d]"
        >
          Free to start, no card. Rather have help? Email me and I&apos;ll set it up with you.
        </a>
      </div>
    </section>
  );
}
