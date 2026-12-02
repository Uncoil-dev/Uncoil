"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type { ReactNode } from "react";
import { BrandLogo } from "@/components/brand-logo";
import { comingSoon, useChoose, type RegionOption } from "./region-options";
import styles from "./region-pages.module.css";

type Region = RegionOption & { origin?: string };
type Props = { regions: Region[]; next: string; intent: "explore" | "build" };

const HOME = process.env.NEXT_PUBLIC_MARKETING_ORIGIN || "https://www.uncoil.dev";
const BODY = "Your account and its traces live in the region you pick. Next you choose Sandbox or Build.";

function Note({ className = "" }: { className?: string }) {
  return (
    <p id="region-note" className={`font-mono text-[11px] uppercase leading-5 tracking-[0.1em] text-[#eceae3]/50 ${className}`}>
      Regions are isolated. Picking another region does not move an existing account or its data.
    </p>
  );
}

function Frame({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="min-h-svh bg-[#090909] text-[#eceae3] selection:bg-[#f4d44d] selection:text-black">
      <header className="flex h-16 items-center justify-between border-b border-[#eceae3]/15 px-5 md:px-8">
        <Link href={HOME} aria-label="Uncoil home" className="inline-flex min-h-11 items-center"><BrandLogo /></Link>
        <span className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#eceae3]/60"><span className="max-sm:hidden">Step </span>1 of 2</span>
      </header>
      <div className="mx-auto w-full max-w-6xl px-5 pb-14 pt-10 sm:px-8 md:px-12 lg:pt-16">
        <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[#f4d44d]">Regional cloud</p>
        <div className="mt-4 flex flex-wrap items-end justify-between gap-x-12 gap-y-4">
          <h1 className="font-pixel text-[clamp(2.6rem,5.4vw,4.8rem)] leading-[0.9] tracking-[-0.07em]">{title}</h1>
          <p className="max-w-sm text-base leading-7 text-[#eceae3]/70">{BODY}</p>
        </div>
        <div className="mt-10 lg:mt-14">{children}</div>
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
  return <span className="w-5 shrink-0 border-x-2 border-[#eceae3]/25 bg-[radial-gradient(#090909_2px,transparent_2.5px)] bg-[length:100%_18px] bg-[#2a2a28] sm:w-7" aria-hidden="true" />;
}

/** 1 · Cabinet: one tall server cabinet. Europe is the live unit with a moving level meter; the other bays are blanked off. */
function CabinetVersion({ regions, next, intent }: Props) {
  const { pending, choose } = useChoose(next, intent);
  const soon = comingSoon(regions);
  return (
    <Frame title="Pick where your traces live.">
      <div className="mx-auto max-w-5xl border-2 border-[#eceae3]/40 bg-[#111] shadow-[10px_10px_0_0_#f4d44d]">
        <div className="flex items-center justify-between border-b-2 border-[#eceae3]/20 px-5 py-3 font-mono text-[10px] uppercase tracking-[0.2em] text-[#eceae3]/55">
          <span>Uncoil cloud · cabinet 01</span>
          <span className="flex items-center gap-2"><span className={`size-2 bg-[#f4d44d] ${styles.led}`} />{regions.length} of {regions.length + soon.length} bays online</span>
        </div>
        <div className="flex">
          <Rail />
          <div className="grid min-w-0 flex-1 gap-2 p-2 sm:gap-3 sm:p-3">
            {regions.map((region) => (
              <button
                key={region.id}
                type="button"
                onClick={() => choose(region.id)}
                disabled={Boolean(pending)}
                aria-describedby="region-note"
                className="group relative grid min-h-40 grid-cols-[minmax(0,1fr)_auto] items-stretch gap-4 bg-[#eceae3] p-5 pl-7 text-left text-[#090909] transition-transform duration-300 ease-out hover:translate-x-3 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f4d44d] disabled:cursor-wait sm:p-6 sm:pl-9"
              >
                <Screws tone="bg-[#090909]/35" />
                <span className="flex min-w-0 flex-col justify-between gap-5">
                  <span className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.18em]">
                    <span className={`size-2.5 bg-[#090909] ${styles.led}`} /> Online · {region.location}
                  </span>
                  <span className="font-pixel text-[clamp(3rem,7vw,6rem)] leading-[0.8] tracking-[-0.07em]">{region.name}</span>
                  <span className="flex h-10 items-end gap-[3px]" aria-hidden="true">
                    {Array.from({ length: 36 }, (_, i) => (
                      <span key={i} className={`h-full w-1.5 ${i % 7 === 3 ? "bg-[#f4d44d]" : "bg-[#090909]"} ${styles.meter}`} style={{ animationDelay: `${-((i * 337) % 1100)}ms`, animationDuration: `${700 + ((i * 131) % 600)}ms` }} />
                    ))}
                  </span>
                </span>
                <span className="flex w-24 flex-col items-center justify-center gap-3 bg-[#f4d44d] font-mono text-[11px] uppercase tracking-[0.16em] sm:w-32">
                  <ArrowRight className="size-7 transition-transform group-hover:translate-x-1" aria-hidden="true" />
                  {pending === region.id ? "Going…" : "Connect"}
                </span>
              </button>
            ))}
            {soon.map((name) => (
              <div key={name} className="relative flex min-h-16 items-center justify-between gap-4 bg-[#1b1b1a] bg-[repeating-linear-gradient(90deg,transparent_0_10px,#ffffff08_10px_12px)] px-7 py-4 sm:px-9">
                <Screws tone="bg-[#eceae3]/20" />
                <span className="bg-[#eceae3]/10 px-3 py-1 font-pixel text-xl leading-none tracking-[-0.04em] text-[#eceae3]/55 sm:text-2xl">{name}</span>
                <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#eceae3]/40">Bay reserved · coming soon</span>
              </div>
            ))}
          </div>
          <Rail />
        </div>
      </div>
      <Note className="mx-auto mt-8 max-w-5xl" />
    </Frame>
  );
}

/** One network port; a plugged one shows the cable's yellow plug. */
function Port({ plugged }: { plugged: boolean }) {
  return (
    <span className="relative mx-auto block h-16 w-20" aria-hidden="true">
      <span className="absolute inset-0 border-4 border-[#eceae3]/70 bg-[#050505]" />
      <span className="absolute left-1/2 top-0 h-3 w-8 -translate-x-1/2 bg-[#eceae3]/70" />
      {plugged ? <span className="absolute inset-2 bg-[#f4d44d]" /> : <span className="absolute inset-3 bg-[#eceae3]/[0.08]" />}
    </span>
  );
}

/** 2 · Patch panel: five ports. Europe's has a cable plugged in, with traces running down it to the connect button. */
function PatchVersion({ regions, next, intent }: Props) {
  const { pending, choose } = useChoose(next, intent);
  const soon = comingSoon(regions);
  const open = regions[0];
  const ports = [...regions.map((r) => ({ name: r.name, open: true })), ...soon.map((name) => ({ name, open: false }))];
  // The cable leaves the first port and steps down and right to the button under the middle.
  const cable = "M 100 0 V 60 H 300 V 120 H 500 V 170";
  return (
    <Frame title="Pick where your traces live.">
      <div className="border-2 border-[#eceae3]/30 bg-[#121211]">
        <div className="flex items-center justify-between border-b-2 border-[#eceae3]/15 px-5 py-3 font-mono text-[10px] uppercase tracking-[0.2em] text-[#eceae3]/50">
          <span>Patch panel · regions</span>
          <span>Port 1 linked</span>
        </div>
        <ol className="grid grid-cols-2 gap-x-4 gap-y-8 px-5 py-8 sm:grid-cols-5">
          {ports.map((port, i) => (
            <li key={port.name} className="text-center">
              <p className={`font-mono text-[10px] uppercase tracking-[0.18em] ${port.open ? "text-[#f4d44d]" : "text-[#eceae3]/35"}`}>Port {i + 1}</p>
              <div className="mt-3"><Port plugged={port.open} /></div>
              <p className={`mt-4 font-pixel text-2xl leading-none tracking-[-0.05em] ${port.open ? "" : "text-[#eceae3]/40"}`}>{port.name}</p>
              <p className="mt-2 flex items-center justify-center gap-2 font-mono text-[10px] uppercase tracking-[0.16em] text-[#eceae3]/45">
                <span className={`size-2 ${port.open ? `bg-[#f4d44d] ${styles.led}` : "bg-[#eceae3]/15"}`} aria-hidden="true" />
                {port.open ? "Link up" : "Coming soon"}
              </p>
            </li>
          ))}
        </ol>
      </div>
      {open ? (
        <div className="relative">
          <svg viewBox="0 0 1000 170" preserveAspectRatio="none" className="hidden h-[170px] w-full sm:block" aria-hidden="true">
            <path id="region-cable" d={cable} fill="none" stroke="#f4d44d" strokeWidth="10" vectorEffect="non-scaling-stroke" />
            <g className="motion-reduce:hidden">
              {[0, 1, 2].map((k) => (
                <rect key={k} x="-5" y="-5" width="10" height="10" fill="#eceae3">
                  <animateMotion dur="2.2s" repeatCount="indefinite" begin={`${-k * 0.73}s`}>
                    <mpath href="#region-cable" />
                  </animateMotion>
                </rect>
              ))}
            </g>
          </svg>
          <div className="flex justify-center">
            <button
              type="button"
              onClick={() => choose(open.id)}
              disabled={Boolean(pending)}
              aria-describedby="region-note"
              className="group mt-6 inline-flex items-center gap-4 border-2 border-[#090909] bg-[#f4d44d] px-7 py-5 text-[#090909] shadow-[6px_6px_0_0_#eceae3] transition-transform hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f4d44d] disabled:cursor-wait sm:mt-0"
            >
              <span className="text-left">
                <span className="block font-pixel text-3xl leading-none tracking-[-0.05em]">{pending === open.id ? "Connecting…" : `Connect to ${open.name}`}</span>
                <span className="mt-2 block font-mono text-[10px] uppercase tracking-[0.16em]">{open.location} · {open.hostname}</span>
              </span>
              <ArrowRight className="size-6 transition-transform group-hover:translate-x-1" aria-hidden="true" />
            </button>
          </div>
        </div>
      ) : null}
      <Note className="mt-10" />
    </Frame>
  );
}

/** 3 · Floor plan: the data centre seen from above. Europe's hall is lit and running; the other halls are still empty shells. */
function FloorVersion({ regions, next, intent }: Props) {
  const { pending, choose } = useChoose(next, intent);
  const soon = comingSoon(regions);
  const open = regions[0];
  const rackRow = (lit: boolean, row: number) => (
    <span key={row} className="flex gap-1.5" aria-hidden="true">
      {Array.from({ length: 8 }, (_, i) => (
        <span key={i} className={`relative h-7 flex-1 ${lit ? "bg-[#eceae3]" : "border border-dashed border-[#eceae3]/15"}`}>
          {lit ? <span className={`absolute right-1 top-1 size-1.5 ${(i + row) % 3 === 0 ? "bg-[#f4d44d]" : "bg-[#090909]"} ${styles.led}`} style={{ animationDelay: `${((i * 5 + row * 3) % 8) * 200}ms` }} /> : null}
        </span>
      ))}
    </span>
  );
  return (
    <Frame title="Pick where your traces live.">
      <div className="grid gap-[2px] border-2 border-[#eceae3]/40 bg-[#eceae3]/40 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        {open ? (
          <button
            type="button"
            onClick={() => choose(open.id)}
            disabled={Boolean(pending)}
            aria-describedby="region-note"
            className="group relative flex min-h-[26rem] flex-col justify-between gap-6 bg-[#090909] bg-[linear-gradient(#ffffff08_1px,transparent_1px),linear-gradient(90deg,#ffffff08_1px,transparent_1px)] bg-[size:24px_24px] p-6 text-left focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-[#f4d44d] disabled:cursor-wait sm:p-8"
          >
            <span className="flex items-start justify-between gap-4">
              <span>
                <span className="block font-mono text-[10px] uppercase tracking-[0.2em] text-[#f4d44d]">Hall A · running</span>
                <span className="mt-3 block font-pixel text-[clamp(2.8rem,5vw,4.6rem)] leading-[0.85] tracking-[-0.07em]">{open.name}</span>
                <span className="mt-3 block font-mono text-[11px] uppercase tracking-[0.14em] text-[#eceae3]/60">{open.location} · {open.hostname}</span>
              </span>
              <span className="inline-flex shrink-0 items-center gap-3 bg-[#f4d44d] px-4 py-3 font-mono text-[11px] uppercase tracking-[0.16em] text-[#090909]">
                {pending === open.id ? "Going…" : "Enter"}
                <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
              </span>
            </span>
            <span className="grid gap-3">{[0, 1, 2, 3].map((row) => rackRow(true, row))}</span>
            <span className="flex items-center gap-3 font-mono text-[10px] uppercase tracking-[0.18em] text-[#eceae3]/50">
              <span className="h-[2px] w-10 bg-[#f4d44d]" aria-hidden="true" /> Door open · traces stored here
            </span>
          </button>
        ) : null}
        <div className="grid gap-[2px] sm:grid-cols-2">
          {soon.map((name, i) => (
            <div key={name} className="flex min-h-48 flex-col justify-between gap-4 bg-[#0d0d0d] p-5">
              <span>
                <span className="block font-mono text-[10px] uppercase tracking-[0.2em] text-[#eceae3]/35">Hall {String.fromCharCode(66 + i)} · being built</span>
                <span className="mt-3 block font-pixel text-2xl leading-none tracking-[-0.05em] text-[#eceae3]/50">{name}</span>
              </span>
              <span className="grid gap-2">{[0, 1].map((row) => rackRow(false, row))}</span>
              <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#eceae3]/35">Coming soon</span>
            </div>
          ))}
        </div>
      </div>
      <Note className="mt-8" />
    </Frame>
  );
}

const VERSIONS: Record<string, (p: Props) => ReactNode> = { "1": CabinetVersion, "2": PatchVersion, "3": FloorVersion };

export function RegionPage({ version, ...props }: Props & { version: string }) {
  const Version = VERSIONS[version] ?? CabinetVersion;
  return <Version {...props} />;
}
