import type { ReactNode } from "react";
import { Check } from "lucide-react";

export type SetupStep = { id: string; label: string };

/** Steps across the top of a setup page: done are ticked, the current one is filled yellow, the rest are outlined. */
export function SetupProgress({ steps, activeIndex }: { steps: readonly SetupStep[]; activeIndex: number }) {
  return (
    <ol className="flex flex-wrap items-center gap-x-3 gap-y-2 font-mono text-[11px] uppercase tracking-[0.08em]" aria-label="Setup progress">
      {steps.map((step, i) => {
        const done = i < activeIndex;
        const active = i === activeIndex;
        return (
          <li key={step.id} aria-current={active ? "step" : undefined} className={`flex items-center gap-2 ${active ? "text-[#E6E9EE]" : done ? "text-[#B8BEC9]" : "text-[#6B7380]"}`}>
            {i > 0 ? <span aria-hidden="true" className="mr-1 hidden h-px w-5 bg-[#262C35] sm:block" /> : null}
            <span aria-hidden="true" className={`inline-flex size-5 shrink-0 items-center justify-center text-[10px] ${done ? "bg-[#1F242C] text-[#f4d44d]" : active ? "bg-[#f4d44d] font-bold text-[#090909]" : "border border-[#262C35]"}`}>
              {done ? <Check className="size-3" strokeWidth={3} /> : i + 1}
            </span>
            <span>{step.label}<span className="sr-only">{done ? " (done)" : active ? " (current)" : ""}</span></span>
          </li>
        );
      })}
    </ol>
  );
}

/**
 * The one full-width page layout for setup: onboarding steps and the dashboard quickstart share it.
 * Header (title, one-line purpose, step progress) on top, then the step content in columns with no outer card.
 */
export function SetupPage({
  eyebrow,
  title,
  purpose,
  progress,
  actions,
  scene,
  children,
}: {
  eyebrow: string;
  title: string;
  purpose: string;
  /** Step progress for the sign-up flow; left out inside the dashboard, where the sidebar already shows the way. */
  progress?: ReactNode;
  actions?: ReactNode;
  /** A small labelled pixel scene at the header's right edge; hidden on narrow screens. */
  scene?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="mx-auto w-full max-w-[1400px] px-4 pb-16 pt-6 text-[#E6E9EE] lg:px-6">
      <header className={`relative border-b border-[#1F242C] pb-5`}>
        <div className="flex items-start justify-between gap-4">
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#8B93A1]">{eyebrow}</p>
          {actions}
        </div>
        <h1 className="mt-2 font-pixel text-[clamp(1.75rem,3.5vw,2.5rem)] leading-none tracking-[-0.05em]">{title}</h1>
        <p className="mt-3 max-w-2xl font-sans text-[13px] leading-5 text-[#8B93A1]">{purpose}</p>
        {progress ? <div className="mt-5">{progress}</div> : null}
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
