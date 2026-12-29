"use client";

import { useEffect, useState, type ReactNode } from "react";
import { PageIcon } from "@/components/marketing/chrome/page-icon";
import { Shot } from "@/components/marketing/home/rounds/shot";
import { useCalm } from "@/components/marketing/home/use-calm";

import { AuthFrame } from "./auth-frame";
import { AUTH_PANELS, type AuthMode, type AuthPanel } from "./auth-panels";

export type { AuthMode };

const STEP_MS = 1500;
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

/** The dark side of an auth page: pixel heading, one sentence, anything passed as children (such as a step track), up to three notes and a real product screen that runs off the right edge on a yellow hard shadow. */
export function AuthNightPanel({ panel, children }: { panel: AuthPanel; children?: ReactNode }) {
  const { active, pick } = useTour(panel.notes.length, panel.rest);
  const mark = panel.notes[active]?.mark;
  return (
    <>
      <h2 className="max-w-[16ch] text-balance font-pixel normal-case text-[clamp(2.4rem,4.2vw,4.5rem)] leading-[0.9] tracking-[-0.07em]">{panel.title}</h2>
      <p className="mt-5 max-w-md text-base leading-7 text-[#eceae3]/80 laptop:mt-3">{panel.body}</p>
      {children}
      {panel.notes.length ? (
        <ul className="mt-7 hidden flex-wrap gap-x-7 gap-y-3 lg:flex laptop:mt-4" onMouseLeave={() => pick(null)}>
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
      <div className="relative mt-8 shadow-[10px_10px_0_0_#f4d44d] lg:mt-10 lg:-mr-16 lg:shadow-[14px_14px_0_0_#f4d44d] laptop:mt-6 laptop:mr-14 laptop:shadow-[10px_10px_0_0_#f4d44d] xl:laptop:mr-20">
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
    </>
  );
}

/**
 * The sign-in page in the shared auth frame: the form on the drafting paper, and the dark side
 * with a real product screen. Presentation only; the form passed in does all of the signing in.
 */
export function AuthSceneShell({ mode, children }: { mode: keyof typeof AUTH_PANELS; children: ReactNode }) {
  return (
    <AuthFrame
      next={mode}
      marks="access"
      title="Welcome back"
      line="Your runs, the steps that broke and what they cost are right where you left them."
      form={children}
      aside={<AuthNightPanel panel={AUTH_PANELS[mode]} />}
      asideLabel="What is waiting for you"
    />
  );
}
