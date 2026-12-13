"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type { ReactNode } from "react";
import { BrandLogo } from "@/components/brand-logo";
import { comingSoon, useChoose, type RegionOption } from "./region-options";
import styles from "./region-pages.module.css";
import { ServerRoom } from "./server-room";
import { GRID_RICH } from "@/components/marketing/home/paper";
import { SeamBand } from "@/components/marketing/home/seam-band";

type Props = { regions: RegionOption[]; next: string; intent: "explore" | "build" };

const HOME = process.env.NEXT_PUBLIC_MARKETING_ORIGIN || "https://www.uncoil.dev";

const INK = { backgroundColor: "#090909" };

/**
 * The page shared by the region step, the connecting screen and the Sandbox or Build step: the
 * pixel headline on the drafting sheet, a dissolve into the dark server room, and the step's
 * content standing across that edge with the room behind it.
 */
export function CloudFrame({ step, title, body, children }: { step?: string; title: string; body?: string; children: ReactNode }) {
  return (
    <main className="relative isolate flex min-h-svh flex-col bg-[#090909] text-[#eceae3] selection:bg-[#f4d44d] selection:text-[#090909]">
      <div className="relative text-[#090909]" style={GRID_RICH}>
        <header className="flex h-16 items-center justify-between border-b border-[#090909]/15 px-5 md:px-8">
          <Link href={HOME} aria-label="Uncoil home" className="inline-flex min-h-11 items-center"><BrandLogo tone="light" /></Link>
          {step ? <span className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#090909]/60">{step}</span> : null}
        </header>
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-end justify-between gap-x-12 gap-y-5 px-5 pb-36 pt-12 sm:px-8 md:px-12 lg:pb-44 lg:pt-20">
          <h1 className="max-w-[14ch] font-pixel text-[clamp(2.8rem,6vw,5.6rem)] normal-case leading-[0.88] tracking-[-0.07em]">
            {title}<span className="text-[#f4d44d] [text-shadow:3px_3px_0_#090909]">.</span>
          </h1>
          {body ? <p className="max-w-sm text-base leading-7 text-[#090909]/75 md:text-lg md:leading-8">{body}</p> : null}
        </div>
      </div>
      <SeamBand from={GRID_RICH} to={INK} kind="dissolve" seed={7} />
      <div className="relative isolate flex-1">
        <ServerRoom />
        <div className="relative mx-auto -mt-40 w-full max-w-6xl px-5 pb-14 sm:px-8 md:px-12 lg:-mt-52">{children}</div>
      </div>
    </main>
  );
}

/** Rack-mount screw heads in the four corners of a panel. */
function Screws({ tone }: { tone: string }) {
  return (
    <>
      {["left-2 top-2", "right-2 top-2", "left-2 bottom-2", "right-2 bottom-2"].map((at) => (
        <span key={at} className={`absolute size-2 ${at} ${tone}`} aria-hidden="true" />
      ))}
    </>
  );
}

/** The rails either side of the cabinet, punched with mounting holes. */
function Rail() {
  return <span className="w-5 shrink-0 border-x-2 border-[#eceae3]/25 bg-[#2a2a28] bg-[radial-gradient(#090909_2px,transparent_2.5px)] bg-[length:100%_18px] sm:w-7" aria-hidden="true" />;
}

/** The server cabinet: a header strip, the rails, and the units between them. */
export function Cabinet({ label, status, children }: { label: string; status: string; children: ReactNode }) {
  return (
    <div className="mx-auto max-w-5xl border-2 border-[#eceae3] bg-[#090909] shadow-[10px_10px_0_0_#f4d44d]">
      <div className="flex items-center justify-between gap-4 border-b-2 border-[#eceae3]/30 px-5 py-3 font-mono text-[10px] uppercase tracking-[0.2em] text-[#eceae3]/55">
        <span>{label}</span>
        <span className="flex items-center gap-2"><span className={`size-2 bg-[#f4d44d] ${styles.led}`} />{status}</span>
      </div>
      <div className="flex">
        <Rail />
        <div className="grid min-w-0 flex-1 gap-2 p-2 sm:gap-3 sm:p-3">{children}</div>
        <Rail />
      </div>
    </div>
  );
}

/** A live unit's face: status line, the region's name and a level meter that moves like traffic. */
export function LiveUnitFace({ region, status, accent = "bg-[#f4d44d] group-hover:bg-[#090909]" }: { region: RegionOption; status: string; accent?: string }) {
  return (
    <span className="flex min-w-0 flex-col justify-between gap-5">
      <span className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.18em]">
        <span className={`size-2.5 bg-current ${styles.led}`} /> {status}
      </span>
      <span className="font-pixel text-[clamp(3rem,7vw,6rem)] leading-[0.8] tracking-[-0.07em]">{region.name}</span>
      <span className="flex flex-col gap-1.5">
      <span className="font-mono text-[10px] uppercase tracking-[0.18em] opacity-60">Traffic, illustrative</span>
      <span className="flex h-10 items-end gap-[3px]" aria-hidden="true">
        {Array.from({ length: 36 }, (_, i) => (
          <span key={i} className={`h-full w-1.5 ${i % 7 === 3 ? accent : "bg-current"} ${styles.meter}`} style={{ animationDelay: `${-((i * 337) % 1100)}ms`, animationDuration: `${700 + ((i * 131) % 600)}ms` }} />
        ))}
      </span>
      </span>
    </span>
  );
}

/** A blank panel over a bay whose region is not open yet. */
export function ReservedBay({ name, place }: { name: string; place: string }) {
  return (
    <div className="relative flex min-h-16 items-center justify-between gap-4 border-2 border-[#eceae3]/25 bg-[repeating-linear-gradient(90deg,transparent_0_10px,#eceae30a_10px_12px)] px-7 py-4 sm:px-9">
      <Screws tone="bg-[#eceae3]/20" />
      <span className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="bg-[#eceae3]/10 px-3 py-1 font-pixel text-xl leading-none tracking-[-0.04em] text-[#eceae3]/55 sm:text-2xl">{name}</span>
        <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#eceae3]/40">{place}</span>
      </span>
      <span className="text-right font-mono text-[10px] uppercase tracking-[0.18em] text-[#eceae3]/40"><span className="max-sm:hidden">Bay reserved · </span>Coming soon</span>
    </div>
  );
}

/**
 * The region step: one server cabinet. Each open region is a live unit you pick; regions still to
 * come are blanked-off bays.
 */
export function RegionPage({ regions, next, intent }: Props) {
  const { pending, choose } = useChoose(next, intent);
  const soon = comingSoon(regions);
  return (
    <CloudFrame step="Step 1 of 2" title="Pick where your traces live" body="Your account and its traces live in the region you pick. Next you choose Sandbox or Build.">
      <div>
        <Cabinet label="Uncoil cloud · cabinet 01" status={`${regions.length} of ${regions.length + soon.length} bays online`}>
          {regions.map((region) => (
            <button
              key={region.id}
              type="button"
              onClick={() => choose(region.id)}
              disabled={Boolean(pending)}
              aria-describedby="region-note"
              className="group relative grid min-h-40 gap-4 border-2 border-[#eceae3] bg-[#090909] text-[#eceae3] transition-colors duration-150 hover:bg-[#eceae3] hover:text-[#090909] focus-visible:bg-[#eceae3] focus-visible:text-[#090909] sm:grid-cols-[minmax(0,1fr)_auto] p-5 pl-7 text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f4d44d] disabled:cursor-wait sm:p-6 sm:pl-9"
            >
              <Screws tone="bg-current opacity-40" />
              <LiveUnitFace region={region} status={`Online · ${region.location}`} />
              <span className="flex items-center gap-2 self-center justify-self-start pr-2 font-mono sm:justify-self-auto text-[11px] uppercase tracking-[0.18em]">
                {pending === region.id ? "Connecting…" : "Connect"}
                <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
              </span>
            </button>
          ))}
          {soon.map((bay) => <ReservedBay key={bay.name} name={bay.name} place={bay.place} />)}
        </Cabinet>
        <p id="region-note" className="mx-auto mt-8 max-w-5xl py-2 font-mono text-[11px] uppercase leading-5 tracking-[0.1em] text-[#eceae3]/60">
          Regions are isolated. Picking another region does not move an existing account or its data.
        </p>
      </div>
    </CloudFrame>
  );
}
