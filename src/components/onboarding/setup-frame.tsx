import Link from "next/link";
import type { ReactNode } from "react";
import { BrandLogo } from "@/components/brand-logo";
import { Band } from "@/components/marketing/home/rounds/dark-field";

/** A setup page of its own, without the dashboard around it: our logo, one way out at the top right, and the page. */
export function SetupFrame({ exit, children }: { exit: ReactNode; children: ReactNode }) {
  return (
    <div className="relative isolate min-h-svh overflow-hidden bg-[#090909] font-sans text-[#ECEAE3]">
      <div aria-hidden="true" className="absolute inset-0 -z-10"><Band at="top" seed={7} rows={6} /><Band at="bottom" seed={11} rows={8} /></div>
      <div className="mx-auto w-full max-w-[1280px] px-5 lg:px-8 min-[1200px]:px-14">
        <header className="flex h-14 items-center justify-between pt-4 lg:h-[60px] lg:pt-[22px]">
          <BrandLogo />
          {exit}
        </header>
        <main className="mt-6 pb-10 lg:mt-[max(32px,calc((100svh-560px)*0.36))] lg:pb-0">{children}</main>
      </div>
    </div>
  );
}

/** What to do on the left, the live window on the right, the same height side by side. Stacked where there is no room for both. */
export function SetupColumns({ left, right }: { left: ReactNode; right: ReactNode }) {
  return (
    <div className="@container">
      <div className="grid max-w-[640px] grid-cols-[minmax(0,1fr)] gap-6 @min-[940px]:h-[500px] @min-[940px]:max-w-none @min-[940px]:grid-cols-[minmax(0,500px)_minmax(384px,1fr)] @min-[940px]:grid-rows-[minmax(0,1fr)] @min-[940px]:gap-9 @min-[1080px]:gap-14">
        <section className="flex min-h-0 min-w-0 flex-col">{left}</section>
        {right}
      </div>
    </div>
  );
}

/** The page's heading, with its yellow period, and the line under it. */
export function SetupHeading({ title, line, long = false }: { title: string; line: string; long?: boolean }) {
  return (
    <>
      <h1 className={`font-pixel text-[38px] normal-case leading-[0.92] tracking-[-0.06em] text-[#ECEAE3] [overflow-wrap:anywhere] ${long ? "line-clamp-2 pb-1 @min-[940px]:text-[40px]" : "@min-[940px]:text-[46px]"}`}>
        {title}<span className="text-[#f4d44d]">.</span>
      </h1>
      <p className="mt-3.5 text-[16px] leading-6 text-[#ECEAE3]/70">{line}</p>
    </>
  );
}

export const SETUP_BOX = "relative flex flex-col border-2 border-[#ECEAE3] bg-[#090909]";
/** Small mono links, such as "Skip setup". Tall enough for a thumb. */
export const SETUP_LINK = "inline-flex min-h-11 items-center font-mono text-[11px] font-medium uppercase tracking-[0.12em] !text-[#ECEAE3]/70 outline-none hover:!text-[#f4d44d] focus-visible:outline-2 focus-visible:outline-[#f4d44d]";

type BarProps = {
  title: string;
  note?: string;
  /** A note about the keyboard says nothing on a phone. */
  noteOnlyWide?: boolean;
  icon: ReactNode;
  /** "done" is the black bar after a copy. */
  tone?: "yellow" | "done";
  /** Outlined where another yellow button sits above it on a narrow page. */
  outlineWhenNarrow?: boolean;
};

const YELLOW = "bg-[#f4d44d] !text-[#090909] hover:bg-[#fff4b5] focus-visible:outline-[#090909] disabled:bg-[#f4d44d]/70";
// The line above is a shadow, so a bar keeps its height when it changes from one to the other.
const OUTLINE = "shadow-[inset_0_2px_0_#ECEAE3] bg-[#090909] !text-[#ECEAE3] focus-visible:outline-[#f4d44d]";
const OUTLINE_NARROW = "@max-[939px]:shadow-[inset_0_2px_0_#ECEAE3] @max-[939px]:bg-[#090909] @max-[939px]:!text-[#ECEAE3] @max-[939px]:focus-visible:outline-[#f4d44d]";

function barClass({ tone = "yellow", outlineWhenNarrow }: Pick<BarProps, "tone" | "outlineWhenNarrow">) {
  return `group flex w-full shrink-0 items-center justify-between gap-4 py-3.5 pl-6 pr-3.5 text-left font-mono outline-none transition-colors focus-visible:outline-2 focus-visible:-outline-offset-4 ${tone === "done" ? OUTLINE : `${YELLOW} ${outlineWhenNarrow ? OUTLINE_NARROW : ""}`}`;
}

function BarContent({ title, note, noteOnlyWide, icon, tone = "yellow", outlineWhenNarrow }: BarProps) {
  return (
    <>
      <span className="min-w-0">
        <span className="block text-[14px] font-medium uppercase leading-5 tracking-[0.12em] @min-[940px]:text-[15px]">{title}</span>
        {note === undefined ? null : <span className={`mt-1 block min-h-4 font-sans text-[12px] leading-4 opacity-70 ${noteOnlyWide ? "@max-[939px]:hidden" : ""}`}>{note}</span>}
      </span>
      <span aria-hidden="true" className={`grid size-11 shrink-0 place-items-center text-[#f4d44d] [&_svg]:size-5 ${tone === "done" ? "" : `bg-[#090909] ${outlineWhenNarrow ? "@max-[939px]:text-[#ECEAE3]" : ""}`}`}>{icon}</span>
    </>
  );
}

/** The one main action of a setup page, as a bar along the bottom of its box. */
export function ActionBar({ onClick, disabled, type = "button", ...bar }: BarProps & { onClick?: () => void; disabled?: boolean; type?: "button" | "submit" }) {
  return <button type={type} onClick={onClick} disabled={disabled} className={barClass(bar)}><BarContent {...bar} /></button>;
}

export function ActionLink({ href, ...bar }: BarProps & { href: string }) {
  return <Link href={href} className={barClass(bar)}><BarContent {...bar} /></Link>;
}
