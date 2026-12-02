"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { BrandLogo } from "@/components/brand-logo";
import { FlapText } from "./flap-text";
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

/** 1 · Departures: an airport split-flap board. Europe is boarding; the rest flip to "soon". */
function BoardVersion({ regions, next, intent }: Props) {
  const { pending, choose } = useChoose(next, intent);
  const soon = comingSoon(regions);
  const head = "font-mono text-[10px] uppercase tracking-[0.2em] text-[#eceae3]/45";
  const tileDim = "bg-[#161616] text-[#eceae3]/45";
  const cols = "grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto] items-center gap-6 px-4 sm:px-6";
  return (
    <Frame title="Pick where your traces live.">
      <div className="border-2 border-[#eceae3]/20 bg-[#0e0e0e] font-mono text-[clamp(0.9rem,1.7vw,1.35rem)] shadow-[8px_8px_0_0_#eceae3]">
        <div className={`${cols} border-b-2 border-[#eceae3]/15 py-3`}>
          <span className={head}>Region</span>
          <span className={`${head} max-sm:hidden`}>Location</span>
          <span className={head}>Status</span>
        </div>
        {regions.map((region) => (
          <button
            key={region.id}
            type="button"
            onClick={() => choose(region.id)}
            disabled={Boolean(pending)}
            aria-describedby="region-note"
            className={`${cols} group w-full border-b-2 border-[#eceae3]/15 py-4 text-left transition-colors hover:bg-[#f4d44d]/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f4d44d] disabled:cursor-wait`}
          >
            <FlapText text={region.name} width={13} tile="bg-[#eceae3] text-[#090909]" />
            <span className="max-sm:hidden"><FlapText text={region.location} delay={150} tile="bg-[#1d1d1d] text-[#eceae3]" /></span>
            <span className="flex items-center gap-3">
              <FlapText text={pending === region.id ? "Going" : "Board"} delay={300} tile="bg-[#f4d44d] text-[#090909]" />
              <ArrowRight className="size-5 shrink-0 text-[#f4d44d] transition-transform group-hover:translate-x-1" aria-hidden="true" />
            </span>
          </button>
        ))}
        {soon.map((name, i) => (
          <div key={name} className={`${cols} border-b-2 border-[#eceae3]/10 py-4 last:border-b-0`}>
            <FlapText text={name} width={13} delay={200 + i * 120} tile={tileDim} />
            <span className="max-sm:hidden"><FlapText text="-" delay={300 + i * 120} tile={tileDim} /></span>
            <span className="pr-8"><FlapText text="Soon" delay={400 + i * 120} tile={tileDim} /></span>
          </div>
        ))}
      </div>
      <Note className="mt-8" />
    </Frame>
  );
}

/** One server rack drawn in blocks; a live one has blinking lights, a planned one is an empty frame. */
function Rack({ live }: { live: boolean }) {
  return (
    <div className={`mx-auto grid w-24 gap-1.5 border-2 p-2 ${live ? "border-[#eceae3] bg-[#141414]" : "border-dashed border-[#eceae3]/20"}`} aria-hidden="true">
      {Array.from({ length: 7 }, (_, i) => (
        <div key={i} className={`flex h-4 items-center justify-end gap-1 px-1.5 ${live ? "bg-[#eceae3]" : "bg-[#eceae3]/[0.06]"}`}>
          {live ? (
            <>
              <span className={`size-1.5 bg-[#f4d44d] ${styles.led}`} style={{ animationDelay: `${(i * 370) % 1600}ms` }} />
              <span className={`size-1.5 bg-[#090909] ${styles.led}`} style={{ animationDelay: `${(i * 610) % 1600}ms` }} />
            </>
          ) : null}
        </div>
      ))}
    </div>
  );
}

/** 2 · Racks: one rack per region. Europe's is switched on and blinking; the others are empty frames. */
function RackVersion({ regions, next, intent }: Props) {
  const { pending, choose } = useChoose(next, intent);
  return (
    <Frame title="Pick where your traces live.">
      <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
        {regions.map((region) => (
          <li key={region.id} className={`${styles.rise} col-span-2 sm:col-span-1`}>
            <button
              type="button"
              onClick={() => choose(region.id)}
              disabled={Boolean(pending)}
              aria-describedby="region-note"
              className="group flex h-full w-full flex-col border-2 border-[#f4d44d] text-left transition-transform hover:-translate-y-1 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f4d44d] disabled:cursor-wait"
            >
              <span className="block px-4 pb-6 pt-8"><Rack live /></span>
              <span className="mt-auto flex items-end justify-between gap-2 bg-[#f4d44d] px-4 py-4 text-[#090909]">
                <span>
                  <span className="block font-pixel text-3xl leading-none tracking-[-0.05em]">{region.name}</span>
                  <span className="mt-2 block font-mono text-[10px] uppercase tracking-[0.12em]">{pending === region.id ? "Connecting…" : `Live · ${region.location}`}</span>
                </span>
                <ArrowRight className="size-5 shrink-0 transition-transform group-hover:translate-x-1" aria-hidden="true" />
              </span>
            </button>
          </li>
        ))}
        {comingSoon(regions).map((name, i) => (
          <li key={name} className={`${styles.rise} flex flex-col border-2 border-[#eceae3]/15`} style={{ animationDelay: `${(i + 1) * 80}ms` }}>
            <span className="block px-4 pb-6 pt-8"><Rack live={false} /></span>
            <span className="mt-auto block border-t-2 border-[#eceae3]/10 px-4 py-4 text-[#eceae3]/45">
              <span className="block font-pixel text-2xl leading-none tracking-[-0.05em]">{name}</span>
              <span className="mt-2 block font-mono text-[10px] uppercase tracking-[0.12em]">Coming soon</span>
            </span>
          </li>
        ))}
      </ul>
      <Note className="mt-8" />
    </Frame>
  );
}

/** Round trip from this browser to the region's health check, in ms; null until measured, -1 if it failed. */
function usePing(origin?: string) {
  const [ms, setMs] = useState<number | null>(null);
  useEffect(() => {
    if (!origin) return;
    let live = true;
    const t0 = performance.now();
    fetch(`${origin}/api/health/region`, { cache: "no-store", mode: "no-cors" })
      .then(() => live && setMs(Math.round(performance.now() - t0)))
      .catch(() => live && setMs(-1));
    return () => { live = false; };
  }, [origin]);
  return ms;
}

function Bars({ on }: { on: number }) {
  return (
    <span className="inline-flex items-end gap-1" aria-hidden="true">
      {[0, 1, 2, 3].map((i) => (
        <span key={i} className={`w-2 ${i < on ? "bg-[#f4d44d]" : "border border-current opacity-40"}`} style={{ height: 6 + i * 5 }} />
      ))}
    </span>
  );
}

/** 3 · Signal: Europe answers with a live round trip from this browser; the others have no signal yet. */
function SignalVersion({ regions, next, intent }: Props) {
  const { pending, choose } = useChoose(next, intent);
  const open = regions[0];
  const ms = usePing(open?.origin);
  return (
    <Frame title="Pick where your traces live.">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        {open ? (
          <button
            type="button"
            onClick={() => choose(open.id)}
            disabled={Boolean(pending)}
            aria-describedby="region-note"
            className="group relative isolate grid min-h-[22rem] overflow-hidden border-2 border-[#f4d44d] p-6 text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f4d44d] disabled:cursor-wait sm:p-8"
          >
            <span className="absolute right-[-6rem] top-1/2 -z-10 size-[26rem] -translate-y-1/2" aria-hidden="true">
              {[0, 800, 1600].map((d) => (
                <span key={d} className={`absolute inset-0 border-2 border-[#f4d44d]/60 ${styles.ring}`} style={{ animationDelay: `${d}ms` }} />
              ))}
              <span className="absolute left-1/2 top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 bg-[#f4d44d]" />
            </span>
            <span className="flex items-center justify-between font-mono text-[11px] uppercase tracking-[0.16em] text-[#f4d44d]">
              <span>Open now</span>
              <Bars on={4} />
            </span>
            <span className="self-end">
              <span className="block font-pixel text-[clamp(3rem,6vw,5.5rem)] leading-[0.85] tracking-[-0.07em]">{open.name}</span>
              <span className="mt-4 block font-mono text-[12px] uppercase tracking-[0.12em] text-[#eceae3]/70">
                {open.location} · {ms === null ? "measuring from you…" : ms < 0 ? open.hostname : `${ms} ms from you`}
              </span>
              <span className="mt-6 inline-flex items-center gap-3 bg-[#f4d44d] px-5 py-3 font-mono text-[12px] uppercase tracking-[0.14em] text-[#090909]">
                {pending === open.id ? "Connecting…" : `Use ${open.name}`}
                <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
              </span>
            </span>
          </button>
        ) : null}
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
          {comingSoon(regions).map((name) => (
            <li key={name} className="flex items-center justify-between gap-4 border-2 border-[#eceae3]/15 px-5 py-4 text-[#eceae3]/45">
              <span>
                <span className="block font-pixel text-2xl leading-none tracking-[-0.05em]">{name}</span>
                <span className="mt-2 block font-mono text-[10px] uppercase tracking-[0.12em]">No signal yet · coming soon</span>
              </span>
              <Bars on={0} />
            </li>
          ))}
        </ul>
      </div>
      <Note className="mt-8" />
    </Frame>
  );
}

const VERSIONS: Record<string, (p: Props) => ReactNode> = { "1": BoardVersion, "2": RackVersion, "3": SignalVersion };

export function RegionPage({ version, ...props }: Props & { version: string }) {
  const Version = VERSIONS[version] ?? BoardVersion;
  return <Version {...props} />;
}
