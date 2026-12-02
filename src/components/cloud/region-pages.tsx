"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type { ReactNode } from "react";
import { BrandLogo } from "@/components/brand-logo";
import { comingSoon, useChoose, type RegionOption } from "./region-options";
import styles from "./region-pages.module.css";
import { ROOM, ServerRoom, type RoomLook } from "./server-room";

type Props = { regions: RegionOption[]; next: string; intent: "explore" | "build"; look?: RoomLook };

const HOME = process.env.NEXT_PUBLIC_MARKETING_ORIGIN || "https://www.uncoil.dev";

/** The page with the server room behind it, shared by the region step and the connecting screen. */
export function CloudFrame({ step, look = "night", children }: { step?: string; look?: RoomLook; children: ReactNode }) {
  const light = ROOM[look].ink === "ink";
  return (
    <main
      data-look={look}
      className={`relative isolate flex min-h-svh flex-col ${ROOM[look].page} ${light ? "text-[#090909] selection:bg-[#090909] selection:text-[#f4d44d]" : "text-[#eceae3] selection:bg-[#f4d44d] selection:text-black"}`}
      style={{ ["--cabinet-shadow" as string]: ROOM[look].shadow }}
    >
      <ServerRoom look={look} />
      <header className={`flex h-16 items-center justify-between border-b px-5 md:px-8 ${light ? "border-[#090909]/15" : "border-[#eceae3]/15"}`}>
        <Link href={HOME} aria-label="Uncoil home" className="inline-flex min-h-11 items-center"><BrandLogo tone={light ? "light" : "dark"} /></Link>
        {step ? <span className="font-mono text-[11px] uppercase tracking-[0.16em] opacity-60">{step}</span> : null}
      </header>
      <div className="mx-auto w-full max-w-6xl flex-1 px-5 pb-14 pt-10 sm:px-8 md:px-12 lg:pt-16">{children}</div>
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
    <div className="mx-auto max-w-5xl border-2 border-[#eceae3]/40 bg-[#111] shadow-[10px_10px_0_0_var(--cabinet-shadow,#f4d44d)]">
      <div className="flex items-center justify-between gap-4 border-b-2 border-[#eceae3]/20 px-5 py-3 font-mono text-[10px] uppercase tracking-[0.2em] text-[#eceae3]/55">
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
export function LiveUnitFace({ region, status }: { region: RegionOption; status: string }) {
  return (
    <span className="flex min-w-0 flex-col justify-between gap-5">
      <span className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.18em]">
        <span className={`size-2.5 bg-[#090909] ${styles.led}`} /> {status}
      </span>
      <span className="font-pixel text-[clamp(3rem,7vw,6rem)] leading-[0.8] tracking-[-0.07em]">{region.name}</span>
      <span className="flex h-10 items-end gap-[3px]" aria-hidden="true">
        {Array.from({ length: 36 }, (_, i) => (
          <span key={i} className={`h-full w-1.5 ${i % 7 === 3 ? "bg-[#f4d44d]" : "bg-[#090909]"} ${styles.meter}`} style={{ animationDelay: `${-((i * 337) % 1100)}ms`, animationDuration: `${700 + ((i * 131) % 600)}ms` }} />
        ))}
      </span>
    </span>
  );
}

/** A blank panel over a bay whose region is not open yet. */
export function ReservedBay({ name, place }: { name: string; place: string }) {
  return (
    <div className="relative flex min-h-16 items-center justify-between gap-4 bg-[#1b1b1a] bg-[repeating-linear-gradient(90deg,transparent_0_10px,#ffffff08_10px_12px)] px-7 py-4 sm:px-9">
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
export function RegionPage({ regions, next, intent, look = "night" }: Props) {
  const { pending, choose } = useChoose(next, intent);
  const soon = comingSoon(regions);
  return (
    <CloudFrame step="Step 1 of 2" look={look}>
      <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[#f4d44d] [[data-look=day]_&]:text-[#090909]/60 [[data-look=floor]_&]:text-[#090909]/60 [[data-look=plan]_&]:text-[#090909]/60">Regional cloud</p>
      <div className="mt-4 flex flex-wrap items-end justify-between gap-x-12 gap-y-4">
        <h1 className="font-pixel text-[clamp(2.6rem,5.4vw,4.8rem)] leading-[0.9] tracking-[-0.07em]">Pick where your traces live.</h1>
        <p className="max-w-sm text-base leading-7 opacity-70">Your account and its traces live in the region you pick. Next you choose Sandbox or Build.</p>
      </div>
      <div className="mt-10 lg:mt-14">
        <Cabinet label="Uncoil cloud · cabinet 01" status={`${regions.length} of ${regions.length + soon.length} bays online`}>
          {regions.map((region) => (
            <button
              key={region.id}
              type="button"
              onClick={() => choose(region.id)}
              disabled={Boolean(pending)}
              aria-describedby="region-note"
              className="group relative grid min-h-40 gap-4 bg-[#eceae3] sm:grid-cols-[minmax(0,1fr)_auto] p-5 pl-7 text-left text-[#090909] transition-transform duration-300 ease-out hover:translate-x-3 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f4d44d] disabled:cursor-wait sm:p-6 sm:pl-9"
            >
              <Screws tone="bg-[#090909]/35" />
              <LiveUnitFace region={region} status={`Online · ${region.location}`} />
              <span className="flex items-center gap-2 self-center justify-self-start pr-2 font-mono sm:justify-self-auto text-[11px] uppercase tracking-[0.18em]">
                {pending === region.id ? "Connecting…" : "Connect"}
                <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
              </span>
            </button>
          ))}
          {soon.map((bay) => <ReservedBay key={bay.name} name={bay.name} place={bay.place} />)}
        </Cabinet>
        <p id="region-note" className="mx-auto mt-8 max-w-5xl py-2 font-mono text-[11px] uppercase leading-5 tracking-[0.1em] text-[#eceae3]/60 [[data-look=day]_&]:text-[#090909]/60 [[data-look=plan]_&]:text-[#090909]/60">
          Regions are isolated. Picking another region does not move an existing account or its data.
        </p>
      </div>
    </CloudFrame>
  );
}
