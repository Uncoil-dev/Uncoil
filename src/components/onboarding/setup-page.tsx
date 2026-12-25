import type { ReactNode } from "react";
import { Check } from "lucide-react";

export type SetupStep = { id: string; label: string };

/** Steps as three bars: done bars are dim yellow and ticked, the current one is bright yellow, the rest are grey. */
export function SetupProgress({ steps, activeIndex }: { steps: readonly SetupStep[]; activeIndex: number }) {
  return (
    <ol className="grid grid-cols-3 gap-1.5 font-mono text-[10px] uppercase tracking-[0.12em]" aria-label="Setup progress">
      {steps.map((step, i) => {
        const done = i < activeIndex;
        const active = i === activeIndex;
        return (
          <li key={step.id} aria-current={active ? "step" : undefined} className={`flex min-w-0 items-center gap-1.5 border-t-[3px] pt-2 ${active ? "border-[#f4d44d] text-[#E6E9EE]" : done ? "border-[#6b5d2a] text-[#8B93A1]" : "border-[#1F242C] text-[#6B7380]"}`}>
            {done ? <Check aria-hidden="true" className="size-3 shrink-0 text-[#f4d44d]" strokeWidth={3} /> : <span aria-hidden="true">{i + 1}</span>}
            <span className="truncate">{step.label}<span className="sr-only">{done ? " (done)" : active ? " (current)" : ""}</span></span>
          </li>
        );
      })}
    </ol>
  );
}

/**
 * The one full-width page layout for setup: onboarding steps and the dashboard quickstart share it.
 * Header (title, one-line purpose, step progress) on top, then the step content in columns with no outer card.
 * With an `aside`, header and steps sit on the left and the aside (the live Runs list) fills the right.
 */
export function SetupPage({
  eyebrow,
  title,
  purpose,
  progress,
  actions,
  scene,
  aside,
  children,
}: {
  eyebrow: string;
  title: ReactNode;
  purpose: ReactNode;
  /** Step progress for the sign-up flow; left out inside the dashboard, where the sidebar already shows the way. */
  progress?: ReactNode;
  actions?: ReactNode;
  /** A small labelled pixel scene at the header's right edge; hidden on narrow screens. */
  scene?: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
}) {
  if (aside) {
    return (
      <div className="mx-auto grid w-full max-w-[1280px] gap-8 px-4 pb-16 pt-6 text-[#E6E9EE] lg:grid-cols-[minmax(0,440px)_minmax(0,1fr)] lg:gap-10 lg:px-8 lg:pt-8">
        <div className="min-w-0">
          <div className="flex items-start justify-between gap-4">
            <p className="font-mono text-[11px] text-[#8B93A1]">{eyebrow}</p>
            {actions}
          </div>
          <h1 className="mt-3 font-pixel text-[clamp(1.9rem,3.2vw,2.4rem)] normal-case leading-none tracking-[-0.04em]">{title}</h1>
          <p className="mt-3 max-w-md font-sans text-[13px] leading-6 text-[#8B93A1]">{purpose}</p>
          {progress ? <div className="mt-5">{progress}</div> : null}
          <div className="mt-7">{children}</div>
        </div>
        <div className="min-w-0 lg:pt-1">{aside}</div>
      </div>
    );
  }
  return (
    <div className="mx-auto w-full max-w-[1400px] px-4 pb-16 pt-6 text-[#E6E9EE] lg:px-6">
      <header className={`relative border-b border-[#1F242C] pb-5`}>
        <div className="flex items-start justify-between gap-4">
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#8B93A1]">{eyebrow}</p>
          {actions}
        </div>
        <h1 className="mt-2 font-pixel text-[clamp(1.75rem,3.5vw,2.5rem)] leading-none tracking-[-0.05em]">{title}</h1>
        <p className="mt-3 max-w-2xl font-sans text-[13px] leading-5 text-[#8B93A1]">{purpose}</p>
        {progress ? <div className={scene ? "mt-5 xl:pr-[324px]" : "mt-5"}>{progress}</div> : null}
        {scene ? <div className="absolute bottom-5 right-0 hidden xl:block">{scene}</div> : null}
      </header>
      <div className="mt-6">{children}</div>
    </div>
  );
}

/** A flat bordered section inside a setup page; the page itself is never boxed. */
export function SetupPanel({ title, children, className = "" }: { title?: string; children: ReactNode; className?: string }) {
  return (
    <section className={`border border-[#1F242C] bg-[#0E1115] p-4 ${className}`}>
      {title ? <h2 className="mb-3 font-mono text-[10px] uppercase tracking-[0.16em] text-[#8B93A1]">{title}</h2> : null}
      {children}
    </section>
  );
}
