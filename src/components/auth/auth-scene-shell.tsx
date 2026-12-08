"use client";

import Link from "next/link";
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { ArrowUpRight } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { PageIcon } from "@/components/marketing/chrome/page-icon";
import { PaperGround } from "@/components/marketing/home/paper";
import { DarkField } from "@/components/marketing/home/rounds/dark-field";
import { Shot } from "@/components/marketing/home/rounds/shot";
import { useCalm } from "@/components/marketing/home/use-calm";
import { getRegionForHostname, getUncoilRegion, type UncoilRegionId } from "@/lib/regions";
import styles from "./auth-scene-shell.module.css";

import { AUTH_PANELS, type AuthMode, type AuthPanel } from "./auth-panels";

export type { AuthMode };

const STEP_MS = 1500;
const noSubscribe = () => () => {};

/** The region the page was served from; the host is only known in the browser. */
function useRegionId(): UncoilRegionId {
  return useSyncExternalStore(
    noSubscribe,
    () => getRegionForHostname(window.location.host) ?? getUncoilRegion().id,
    () => getUncoilRegion().id,
  );
}

/** Visits each note once, then rests on `rest`. Pointing at a note picks it; nothing loops. */
function useTour(count: number, rest: number) {
  const calm = useCalm();
  const [step, setStep] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  useEffect(() => {
    if (calm || count < 2) return;
    const timers = Array.from({ length: count }, (_, i) => window.setTimeout(() => setStep(i + 1 < count ? i + 1 : rest), (i + 1) * STEP_MS));
    return () => timers.forEach(clearTimeout);
  }, [calm, count, rest]);
  return { active: picked ?? (calm || count < 2 ? rest : step), pick: setPicked };
}

/** The dark half of the auth pages: pixel-fade ground, pixel heading, one sentence and a real product screen hanging out of its bottom edge. */
export function AuthNightPanel({ panel, children }: { panel: AuthPanel; children?: ReactNode }) {
  const { active, pick } = useTour(panel.notes.length, panel.rest);
  const mark = panel.notes[active]?.mark;
  return (
    <div className="relative isolate bg-[#090909] px-6 pt-10 text-[#eceae3] sm:px-10 lg:pt-14 xl:px-14">
      <DarkField edges="top" />
      {(["left-3 top-3 border-l-2 border-t-2", "right-3 top-3 border-r-2 border-t-2", "left-3 bottom-3 border-b-2 border-l-2", "right-3 bottom-3 border-b-2 border-r-2"] as const).map((c) => (
        <span key={c} aria-hidden="true" className={`absolute size-4 border-[#eceae3]/35 ${c}`} />
      ))}
      <h1 className="max-w-[16ch] text-balance font-pixel normal-case text-[clamp(2.4rem,4.2vw,4.5rem)] leading-[0.9] tracking-[-0.07em]">{panel.title}</h1>
      <p className="mt-5 max-w-md text-base leading-7 text-[#eceae3]/80">{panel.body}</p>
      {panel.notes.length ? (
        <ul className="mt-7 hidden flex-wrap gap-x-7 gap-y-3 lg:flex" onMouseLeave={() => pick(null)}>
          {panel.notes.map((note, i) => (
            <li key={note.name}>
              <button type="button" onMouseEnter={() => pick(i)} onFocus={() => pick(i)} onBlur={() => pick(null)} aria-pressed={active === i} className={`flex min-h-11 items-center gap-2.5 font-mono text-[11px] uppercase tracking-[0.14em] transition-colors duration-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f4d44d] ${active === i ? "text-[#eceae3]" : "text-[#eceae3]/50 hover:text-[#eceae3]/80"}`}>
                <PageIcon menu={note.icon[0]} index={note.icon[1]} />
                {note.name}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="relative mt-8 -mb-10 shadow-[8px_8px_0_0_#eceae3] lg:mt-10 lg:-mb-14">
        {panel.phoneCrop ? <Shot {...panel.picture} crop={panel.phoneCrop} className="border-2 border-[#eceae3] lg:hidden" /> : null}
        <Shot {...panel.picture} className={`border-2 border-[#eceae3] ${panel.phoneCrop ? "hidden lg:block" : ""}`} />
        {mark && (
          <span
            aria-hidden="true"
            className={`absolute border-[3px] border-[#f4d44d] transition-all duration-500 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none ${panel.phoneCrop ? "hidden lg:block" : ""}`}
            style={{
              left: `${((mark.x - panel.picture.crop.x) / panel.picture.crop.w) * 100}%`,
              top: `${((mark.y - panel.picture.crop.y) / panel.picture.crop.h) * 100}%`,
              width: `${(mark.w / panel.picture.crop.w) * 100}%`,
              height: `${(mark.h / panel.picture.crop.h) * 100}%`,
            }}
          />
        )}
      </div>
      {children}
    </div>
  );
}

/**
 * The sign-in and sign-up page: the form in a ruled box on the drafting-paper ground, and a dark
 * panel beside it (below it on phones) with a real product screen. Presentation only; the form
 * passed in does all of the signing in.
 */
export function AuthSceneShell({ mode, children }: { mode: AuthMode; children: ReactNode }) {
  const region = getUncoilRegion(useRegionId());
  const panel = AUTH_PANELS[mode];

  return (
    <PaperGround marks="access" className="min-h-svh selection:bg-[#090909] selection:text-[#f4d44d]">
      <main className="lg:grid lg:min-h-svh lg:grid-cols-[minmax(460px,42%)_1fr]">
        <section className="flex flex-col px-5 pb-8 pt-5 sm:px-8 lg:min-h-svh lg:px-12 lg:py-8 xl:px-16">
          <div className="mx-auto w-full max-w-[440px]">
            <Link href="/" aria-label="Uncoil home" className="inline-flex min-h-11 items-center focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#090909]">
              <BrandLogo tone="light" />
            </Link>
          </div>

          <div className="flex flex-1 items-center py-6 lg:py-8">
            <div className={`${styles.form} mx-auto w-full max-w-[440px] border-2 border-[#090909] bg-[#eceae3] p-6 shadow-[8px_8px_0_0_#090909] sm:p-8`}>{children}</div>
          </div>

          <div className="mx-auto flex w-full max-w-[440px] flex-wrap items-center justify-between gap-x-6 font-mono text-[11px] uppercase tracking-[0.14em] text-[#090909]/70">
            <Link href={`/cloud?next=/${mode}`} className="inline-flex min-h-11 items-center hover:text-[#090909] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909]">
              {region.flag} {region.shortName} region · Change
            </Link>
            <Link href={process.env.NEXT_PUBLIC_MARKETING_ORIGIN || "https://www.uncoil.dev"} className="inline-flex min-h-11 items-center gap-2 hover:text-[#090909] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909]">
              Back to site <ArrowUpRight className="size-3.5" aria-hidden="true" />
            </Link>
          </div>
        </section>

        <aside className="px-5 pb-20 sm:px-8 lg:sticky lg:top-0 lg:flex lg:h-svh lg:flex-col lg:justify-center lg:py-6 lg:pb-20 lg:pl-0 lg:pr-6 xl:pr-8" aria-label={mode === "sign-up" ? "What happens after you sign up" : "What is waiting for you"}>
          <AuthNightPanel panel={panel} />
        </aside>
      </main>
    </PaperGround>
  );
}
