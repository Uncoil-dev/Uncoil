"use client";

import Link from "next/link";
import { useRef, useState, type ReactNode } from "react";
import { BrandLogo } from "@/components/brand-logo";
import { RegionButton, RegionOptions, comingSoon, useChoose, type RegionOption } from "./region-options";
import { RegionScene } from "./region-scene";
import { regionFractions } from "./region-scene-beats";

type Props = { regions: RegionOption[]; next: string; intent: "explore" | "build" };

const HOME = process.env.NEXT_PUBLIC_MARKETING_ORIGIN || "https://www.uncoil.dev";
const TITLE = "Pick where your traces live.";
const BODY = "Your account and its traces live in the region you pick. Next you choose Sandbox or Build.";

function Note({ className = "" }: { className?: string }) {
  return (
    <p id="region-note" className={`font-mono text-[11px] uppercase leading-5 tracking-[0.1em] opacity-55 ${className}`}>
      Regions are isolated. Picking another region does not move an existing account or its data.
    </p>
  );
}

function TopBar({ tone = "dark" }: { tone?: "dark" | "cream" }) {
  return (
    <header className={`flex h-16 items-center justify-between border-b px-5 md:px-8 ${tone === "dark" ? "border-[#eceae3]/15" : "border-[#090909]/15"}`}>
      <Link href={HOME} aria-label="Uncoil home" className="inline-flex min-h-11 items-center">
        <BrandLogo tone={tone === "dark" ? undefined : "light"} />
      </Link>
      <span className="font-mono text-[11px] uppercase tracking-[0.16em] opacity-60"><span className="max-sm:hidden">Step </span>1 of 2</span>
    </header>
  );
}

/** Names under each marker on the path; the open region's is its button when `choose` is given. */
function StopLabels({ regions, stops, pending, choose }: { regions: RegionOption[]; stops: readonly number[]; pending: string | null; choose?: (id: string) => void }) {
  const names = [...regions.map((r) => r.name), ...comingSoon(regions)];
  return (
    <ol className="relative h-full">
      {names.map((name, i) => {
        const region = regions.find((r) => r.name === name);
        return (
          <li key={name} className="absolute top-0 -translate-x-1/2 text-center" style={{ left: `${(stops[i] ?? 0) * 100}%`, width: region && choose ? "18rem" : "10rem" }}>
            {region && choose ? (
              <RegionButton region={region} pending={pending} onChoose={choose} compact />
            ) : region ? (
              <>
                <p className="font-pixel text-xl leading-none tracking-[-0.05em] text-[#f4d44d] xl:text-2xl">{name}</p>
                <p className="mt-2 font-mono text-[11px] uppercase tracking-[0.12em] text-[#eceae3]/70">Open · {region.location}</p>
              </>
            ) : (
              <>
                <p className="font-pixel text-xl leading-none tracking-[-0.05em] text-[#eceae3]/45 xl:text-2xl">{name}</p>
                <p className="mt-2 font-mono text-[11px] uppercase tracking-[0.12em] text-[#eceae3]/35">Coming soon</p>
              </>
            )}
          </li>
        );
      })}
    </ol>
  );
}

function useStops(regions: RegionOption[]) {
  const count = regions.length + comingSoon(regions).length;
  const [stops, setStops] = useState<readonly number[]>(regionFractions(count));
  return { count, stops, setStops };
}

/** 1 · Path: the whole step is the night path; the regions stand along it and Europe is the button under its flag. */
function PathVersion({ regions, next, intent }: Props) {
  const ref = useRef<HTMLElement>(null);
  const { count, stops, setStops } = useStops(regions);
  const { pending, choose } = useChoose(next, intent);
  return (
    <main className="min-h-svh bg-[#090909] text-[#eceae3]">
      <TopBar />
      <section ref={ref} className="relative isolate hidden min-h-[calc(100svh-4rem)] overflow-hidden lg:block">
        <RegionScene count={count} reserve={190} sceneRef={ref} onStops={setStops} />
        <div data-clear className="relative w-fit max-w-[44rem] px-10 pt-14 xl:px-14 xl:pt-20">
          <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[#f4d44d]">Regional cloud</p>
          <h1 className="mt-5 font-pixel text-[clamp(2.8rem,4.6vw,5rem)] leading-[0.9] tracking-[-0.07em]">{TITLE}</h1>
          <p className="mt-5 max-w-md text-base leading-7 text-[#eceae3]/80">{BODY}</p>
        </div>
        <div className="absolute inset-x-0 bottom-0" style={{ height: 190 - 24 }}>
          <StopLabels regions={regions} stops={stops} pending={pending} choose={choose} />
        </div>
        <Note className="absolute bottom-6 right-10 max-w-xs text-right xl:right-14" />
      </section>
      <PhoneFallback regions={regions} next={next} intent={intent} />
    </main>
  );
}

/** 2 · Split: the sign-up page's layout. The list on cream, the night path beside it with the robot at Europe's flag. */
function SplitVersion({ regions, next, intent }: Props) {
  const ref = useRef<HTMLElement>(null);
  const { count, stops, setStops } = useStops(regions);
  return (
    <main className="min-h-svh bg-[#eceae3] text-[#090909] lg:grid lg:grid-cols-[minmax(480px,40%)_1fr]">
      <section className="flex min-h-svh flex-col px-5 py-8 sm:px-8 lg:px-12 xl:px-16">
        <Link href={HOME} aria-label="Uncoil home" className="inline-flex min-h-11 items-center"><BrandLogo tone="light" /></Link>
        <div className="flex flex-1 flex-col justify-center py-10 [--region-shadow:#090909]">
          <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[#090909]/60">Step 1 of 2 · Regional cloud</p>
          <h1 className="mt-4 font-pixel text-[clamp(2.4rem,4vw,3.6rem)] leading-[0.9] tracking-[-0.07em] lg:hidden">{TITLE}</h1>
          <p className="mb-8 mt-3 font-pixel text-3xl leading-none tracking-[-0.05em] max-lg:hidden">Choose a region</p>
          <RegionOptions regions={regions} next={next} intent={intent} tone="cream" />
          <Note className="mt-6" />
        </div>
      </section>
      <aside ref={ref} className="relative isolate hidden overflow-hidden bg-[#090909] text-[#eceae3] lg:sticky lg:top-0 lg:block lg:h-svh">
        <RegionScene count={count} reserve={120} sceneRef={ref} onStops={setStops} />
        <div data-clear className="relative w-fit max-w-[40rem] px-10 pt-14 xl:px-14 xl:pt-20">
          <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[#f4d44d]">Regional cloud</p>
          <h2 className="mt-5 font-pixel text-[clamp(2.6rem,4.4vw,5rem)] leading-[0.9] tracking-[-0.07em]">{TITLE}</h2>
          <p className="mt-5 max-w-md text-base leading-7 text-[#eceae3]/80">{BODY}</p>
        </div>
        <div className="absolute inset-x-0 bottom-0" style={{ height: 120 - 24 }}>
          <StopLabels regions={regions} stops={stops} pending={null} />
        </div>
      </aside>
    </main>
  );
}

/** 3 · Band: heading and list up top, and the night path as a wide band under them with each region named. */
function BandVersion({ regions, next, intent }: Props) {
  const ref = useRef<HTMLElement>(null);
  const { count, stops, setStops } = useStops(regions);
  return (
    <main className="flex min-h-svh flex-col bg-[#090909] text-[#eceae3]">
      <TopBar />
      <div className="mx-auto grid w-full max-w-6xl gap-x-16 gap-y-10 px-5 pb-6 pt-10 sm:px-8 md:px-12 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:items-center lg:pt-14">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[#f4d44d]">Regional cloud</p>
          <h1 className="mt-4 font-pixel text-[clamp(2.6rem,5vw,4.5rem)] leading-[0.9] tracking-[-0.07em]">{TITLE}</h1>
          <p className="mt-6 max-w-sm text-base leading-7 text-[#eceae3]/75">{BODY}</p>
          <Note className="mt-6 max-w-sm" />
        </div>
        <RegionOptions regions={regions} next={next} intent={intent} />
      </div>
      <section ref={ref} className="relative isolate mt-auto hidden h-[20rem] overflow-hidden md:block">
        <RegionScene count={count} reserve={100} sceneRef={ref} onStops={setStops} />
        <div className="absolute inset-x-0 bottom-0" style={{ height: 100 - 24 }}>
          <StopLabels regions={regions} stops={stops} pending={null} />
        </div>
      </section>
    </main>
  );
}

/** Below desktop width every version shows the same short path band over the list. */
function PhoneFallback({ regions, next, intent }: Props) {
  const ref = useRef<HTMLElement>(null);
  const { count } = useStops(regions);
  return (
    <div className="lg:hidden">
      <section ref={ref} className="relative isolate h-40 overflow-hidden">
        <RegionScene count={count} reserve={8} sceneRef={ref} />
      </section>
      <div className="px-5 pb-12 pt-8 sm:px-8">
        <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[#f4d44d]">Regional cloud</p>
        <h1 className="mt-4 font-pixel text-[clamp(2.4rem,8vw,3.6rem)] leading-[0.9] tracking-[-0.07em]">{TITLE}</h1>
        <p className="mb-8 mt-5 text-base leading-7 text-[#eceae3]/75">{BODY}</p>
        <RegionOptions regions={regions} next={next} intent={intent} />
        <Note className="mt-6" />
      </div>
    </div>
  );
}

const VERSIONS: Record<string, (p: Props) => ReactNode> = { "1": PathVersion, "2": SplitVersion, "3": BandVersion };

export function RegionPage({ version, ...props }: Props & { version: string }) {
  const Version = VERSIONS[version] ?? PathVersion;
  return <Version {...props} />;
}
