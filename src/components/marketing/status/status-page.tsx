"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { CSSProperties, ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { motion } from "framer-motion";
import { appHref } from "@/lib/app-links";
import { PageIcon } from "@/components/marketing/chrome/page-icon";
import { HeroMarks, PAPER } from "@/components/marketing/home/hero";
import { GRAIN, GRID, PaperGround } from "@/components/marketing/home/paper";
import { DarkField } from "@/components/marketing/home/rounds/dark-field";
import { SeamBand } from "@/components/marketing/home/seam-band";
import { BODY, DUR, EASE, H2, LABEL, primary, secondary } from "@/components/marketing/home/ui";
import { useCalm } from "@/components/marketing/home/use-calm";

// The 404 and 500 pages, built from the homepage's parts. 404: a light drafting-sheet top that
// reads the missed page as one run stopped at its route step, a dissolve, then a dark sheet of
// labelled ways on. 500: the same top on the night ground, stopped at render, stairs up to a light
// sheet with three ways on. No scenes, no giant numerals.

const WRAP = "mx-auto w-full max-w-[1280px] px-5 md:px-10";
const MAIL = "hello@uncoil.dev";
const INK: CSSProperties = { backgroundColor: "#090909" };

/** What a page load goes through, in order. An error page marks the one that stopped. */
export const STEPS = ["request", "route", "load", "render", "respond"] as const;

/** Where most visitors of a missing page were trying to go. `icon` is the menu and place of the page's picture. */
export const WAYS_ON = [
  { title: "Home", body: "Start from the top", href: "/", icon: ["Home", 0] },
  { title: "Pricing", body: "Free, then flat plans", href: "/pricing", icon: ["Pricing", 0] },
  { title: "Docs", body: "Install and send a first trace", href: "/docs", icon: ["Developers", 0] },
  { title: "Trace viewer", body: "See every step of a run", href: "/product/trace-viewer", icon: ["Product", 0] },
  { title: "Blog", body: "Agent engineering notes", href: "/blog", icon: ["Company", 0] },
  { title: "Live demo", body: "Click around a sample project", href: appHref("/demo/project"), icon: ["Product", 5] },
] as const;

type Tone = "paper" | "ink";

/** A pixel cross: the step where the run stopped. */
function Cross({ tone }: { tone: Tone }) {
  return (
    <svg viewBox="0 0 7 7" width={21} height={21} shapeRendering="crispEdges" aria-hidden="true">
      {[0, 1, 2, 3, 4, 5, 6].map((k) => (
        <g key={k} fill={tone === "ink" ? "#f4d44d" : "#090909"}>
          <rect x={k} y={k} width="1" height="1" />
          <rect x={6 - k} y={k} width="1" height="1" />
        </g>
      ))}
    </svg>
  );
}

/**
 * The page load drawn as a run: solid up to the step that stopped, a pixel cross there, dashed for
 * the steps that never happened. The line draws once, then holds.
 */
function RunLine({ failedAt, tone }: { failedAt: number; tone: Tone }) {
  const calm = useCalm();
  const ink = tone === "ink";
  const share = (i: number) => (i / (STEPS.length - 1)) * 100;
  const fg = ink ? "#eceae3" : "#090909";
  const done = ink ? "#f4d44d" : "#090909";
  return (
    <div className="relative h-14" role="img" aria-label={`The page load stopped at step ${failedAt + 1} of ${STEPS.length}: ${STEPS[failedAt]}.`}>
      <span className="absolute inset-x-0 top-[10px] border-t border-dashed" style={{ borderColor: `${fg}40` }} />
      <motion.span
        className="absolute left-0 top-[9px] h-[2px]"
        style={{ backgroundColor: done }}
        initial={calm ? false : { width: 0 }}
        animate={{ width: `${share(failedAt)}%` }}
        transition={{ duration: DUR.slow, ease: EASE, delay: 0.35 }}
      />
      {STEPS.map((step, i) => {
        const failed = i === failedAt;
        const place = i === 0 ? "items-start" : i === STEPS.length - 1 ? "-translate-x-full items-end" : "-translate-x-1/2 items-center";
        return (
          <span key={step} className={`absolute top-0 flex flex-col gap-3 ${place}`} style={{ left: `${share(i)}%` }}>
            <span className="flex h-[21px] items-center">
              {failed ? (
                <Cross tone={tone} />
              ) : (
                <span className="block size-[9px] border" style={i < failedAt ? { backgroundColor: done, borderColor: done } : { backgroundColor: ink ? "#090909" : "#eceae3", borderColor: `${fg}66` }} />
              )}
            </span>
            <span className={`${failed ? "block" : "hidden sm:block"} whitespace-nowrap ${LABEL}`} style={{ color: failed ? (ink ? "#f4d44d" : "#090909") : `${fg}80`, fontWeight: failed ? 600 : undefined }}>
              {step}
            </span>
          </span>
        );
      })}
    </div>
  );
}

/** The one line of data under the run: what was asked for and what came back. */
function Record({ tone, children }: { tone: Tone; children: ReactNode }) {
  const ink = tone === "ink";
  return (
    <p className={`mt-6 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 ${LABEL} ${ink ? "text-[#eceae3]/60" : "text-[#090909]/65"}`}>
      {children}
    </p>
  );
}

type TopProps = {
  tone: Tone;
  failedAt: number;
  title: string;
  body: string;
  record: ReactNode;
  actions: ReactNode;
};

/** The top of both pages: pixel headline with the homepage's hard-shadowed period, one line, two buttons, the stopped run. */
function Top({ tone, failedAt, title, body, record, actions }: TopProps) {
  const calm = useCalm();
  const ink = tone === "ink";
  const fade = (d: number) => ({ initial: { opacity: 0, y: 18 }, animate: { opacity: 1, y: 0 }, transition: calm ? { duration: 0 } : { duration: DUR.slow, delay: d, ease: EASE } });
  return (
    <section
      className={`relative isolate overflow-hidden ${ink ? "bg-[#090909] text-[#eceae3]" : "text-[#090909]"}`}
      style={ink ? undefined : PAPER}
      aria-labelledby="status-title"
    >
      {ink ? <DarkField edges="top" /> : <span aria-hidden="true" className="pointer-events-none absolute inset-0 -z-20" style={GRAIN} />}
      {!ink && <HeroMarks />}
      <div className={`relative ${WRAP} pb-12 pt-16 md:pb-16 md:pt-24`}>
        <motion.h1 {...fade(0.05)} id="status-title" className="max-w-[14ch] font-pixel text-[clamp(3rem,7vw,7rem)] normal-case leading-[0.88] tracking-[-0.07em]">
          {title}
          <span className={`text-[#f4d44d] ${ink ? "[text-shadow:3px_3px_0_#eceae3]" : "[text-shadow:3px_3px_0_#090909]"}`}>.</span>
        </motion.h1>
        <motion.p {...fade(0.18)} className={`mt-6 max-w-[34rem] ${BODY} ${ink ? "text-[#eceae3]/70" : "text-[#090909]/75"}`}>{body}</motion.p>
        <motion.div {...fade(0.28)} className="mt-8 flex flex-col gap-4 sm:flex-row sm:items-center">{actions}</motion.div>
        <motion.div {...fade(0.4)} className="mt-14 md:mt-20">
          <RunLine failedAt={failedAt} tone={tone} />
          <Record tone={tone}>{record}</Record>
        </motion.div>
      </div>
    </section>
  );
}

/** A tile that rises in once when it scrolls into view, then holds. */
function Tile({ i, className, children }: { i: number; className: string; children: ReactNode }) {
  const calm = useCalm();
  return (
    <motion.li
      className={className}
      initial={calm ? false : { opacity: 0, y: 14 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.4 }}
      transition={{ duration: DUR.base, ease: EASE, delay: i * 0.06 }}
    >
      {children}
    </motion.li>
  );
}

function TileText({ title, body }: { title: string; body: string }) {
  return (
    <span className="min-w-0">
      <span className="block font-pixel text-[1.75rem] leading-none tracking-[-0.05em]">{title}</span>
      <span className="mt-2 block text-[15px] leading-6 opacity-70">{body}</span>
    </span>
  );
}

const DARK_TILE =
  "group flex h-full items-start gap-5 p-5 sm:min-h-[128px] sm:p-6 text-left text-[#eceae3] transition-colors duration-200 hover:bg-[#eceae3] hover:text-[#090909] focus-visible:bg-[#eceae3] focus-visible:text-[#090909] focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-[#f4d44d]";
const LIGHT_TILE =
  "group flex h-full min-h-[150px] w-full items-start gap-5 bg-[#eceae3] p-6 text-left text-[#090909] transition-colors duration-200 hover:bg-[#090909] hover:text-[#eceae3] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909]";

const darkMail = "border-b border-[#eceae3]/60 text-[#eceae3] hover:border-[#f4d44d] hover:text-[#f4d44d] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f4d44d]";
const lightMail = "border-b border-[#090909] text-[#090909] hover:bg-[#f4d44d] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909]";

/** The missed address, read on the client so both 404 files show it. */
function Asked() {
  const path = usePathname();
  return path ? <span className="min-w-0 break-all normal-case tracking-[0.04em]">{path}</span> : null;
}

/** The page for an address with nothing behind it. `project` is for a dashboard link whose project does not exist or cannot be opened. */
export function NotFoundPage({ project = false }: { project?: boolean }) {
  return (
    <div className="overflow-x-clip bg-[#090909]">
      <Top
        tone="paper"
        failedAt={1}
        title={project ? "Project not found" : "This run stops here"}
        body={project
          ? "The link may be missing a few characters, or the project was deleted or belongs to an account you can't open. Copy the whole link again, or pick the project from your dashboard."
          : "The page you asked for moved, never existed, or belongs to a project you can't open. Everything else is where you left it."}
        record={
          <>
            <span>GET</span>
            <Asked />
            <span aria-hidden="true">→</span>
            <span className="font-semibold text-[#090909]">404 · {project ? "no project" : "no page"} at this address</span>
          </>
        }
        actions={
          <>
            <Link href={project ? "/dashboard" : "/"} className={`w-full sm:w-auto ${primary("cream")}`}>
              {project ? "Open your projects" : "Back home"} <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
            </Link>
            <Link href="/docs" className={`w-full sm:w-auto ${secondary("cream")}`}>Read the docs</Link>
          </>
        }
      />
      <SeamBand from={PAPER} to={INK} kind="dissolve" seed={4} />
      <section className="relative isolate bg-[#090909] text-[#eceae3]" aria-labelledby="way-on">
        <DarkField edges="bottom" />
        <div className={`relative ${WRAP} grid gap-10 pb-16 pt-10 md:pb-24 md:pt-14 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.6fr)] lg:gap-16`}>
          <div className="flex flex-col">
            <h2 id="way-on" className={H2}>Where were you headed?</h2>
            <p className={`mt-6 max-w-sm text-[#eceae3]/70 ${BODY}`}>Most people who land here were looking for one of these.</p>
            <p className="mt-auto pt-8 text-[15px] leading-6 text-[#eceae3]/60">
              Followed a link that should have worked? Tell me which one at{" "}
              <a href={`mailto:${MAIL}?subject=Broken%20link`} className={darkMail}>{MAIL}</a> and I&apos;ll fix it.
            </p>
          </div>
          <ul className="grid self-start border-l-2 border-t-2 border-[#eceae3]/80 sm:grid-cols-2">
            {WAYS_ON.map((way, i) => (
              <Tile key={way.href} i={i} className="border-b-2 border-r-2 border-[#eceae3]/80">
                <Link href={way.href} className={DARK_TILE}>
                  <PageIcon menu={way.icon[0]} index={way.icon[1]} />
                  <TileText title={way.title} body={way.body} />
                </Link>
              </Tile>
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
}

/** The page for a crash while rendering. `reference` is the id the crash was logged under. */
export function ErrorPage({ reference, onRetry }: { reference?: string; onRetry: () => void }) {
  const subject = encodeURIComponent(reference ? `Error on uncoil.dev (ref ${reference})` : "Error on uncoil.dev");
  return (
    <div className="overflow-x-clip bg-[#090909]" role="alert">
      <Top
        tone="ink"
        failedAt={3}
        title="Something broke on our side"
        body="That one's on us. It has been logged, so there is nothing you need to send. Trying again often does it."
        record={
          <>
            <span>render</span>
            <span aria-hidden="true">→</span>
            <span className="font-semibold text-[#f4d44d]">500 · logged</span>
            {reference ? <span>ref {reference}</span> : null}
          </>
        }
        actions={
          <>
            <button type="button" onClick={onRetry} className={`w-full sm:w-auto ${primary("ink")}`}>Try again</button>
            <Link href="/status" className={`w-full sm:w-auto ${secondary("ink")}`}>Check status</Link>
          </>
        }
      />
      <SeamBand from={INK} to={GRID} kind="stairs" seed={6} />
      <PaperGround marks="detour">
        <section className={`${WRAP} pb-16 pt-8 md:pb-24 md:pt-12`} aria-labelledby="way-on">
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.8fr)] lg:items-end lg:gap-16">
            <h2 id="way-on" className={H2}>Three ways on.</h2>
            <p className={`max-w-md text-[#090909]/70 lg:justify-self-end ${BODY}`}>Nothing you did caused this. Pick whichever gets you moving.</p>
          </div>
          <ul className="mt-10 grid gap-5 md:mt-12 md:grid-cols-3 md:gap-6">
            <Tile i={0} className="border-2 border-[#090909] shadow-[5px_5px_0_0_#090909]">
              <button type="button" onClick={onRetry} className={LIGHT_TILE}>
                <PageIcon menu="Solutions" index={2} />
                <TileText title="Try again" body="Load the page once more. Most hiccups clear on the second go." />
              </button>
            </Tile>
            <Tile i={1} className="border-2 border-[#090909] shadow-[5px_5px_0_0_#090909]">
              <Link href="/status" className={LIGHT_TILE}>
                <PageIcon menu="Company" index={4} />
                <TileText title="Check status" body="See whether something bigger is down right now." />
              </Link>
            </Tile>
            <Tile i={2} className="border-2 border-[#090909] shadow-[5px_5px_0_0_#090909]">
              <a href={`mailto:${MAIL}?subject=${subject}`} className={LIGHT_TILE}>
                <PageIcon menu="Company" index={5} />
                <TileText title="Write to me" body={reference ? "The reference is already in the subject line." : "Say what you were doing and I'll look into it."} />
              </a>
            </Tile>
          </ul>
          <p className="mt-10 text-[15px] leading-6 text-[#090909]/70">
            Uncoil is built by one person. Mail to <a href={`mailto:${MAIL}?subject=${subject}`} className={lightMail}>{MAIL}</a> reaches me directly.
          </p>
        </section>
      </PaperGround>
    </div>
  );
}
