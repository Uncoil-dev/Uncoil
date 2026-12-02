"use client";

import Link from "next/link";
import { useRef, type ReactNode, type RefObject } from "react";
import { ArrowRight } from "lucide-react";
import { motion } from "framer-motion";
import { appHref } from "@/lib/app-links";
import { PageIcon } from "@/components/marketing/chrome/page-icon";
import { TrailScene } from "@/components/marketing/chrome/trail-scene";
import { BODY, DUR, EASE, H2, LABEL, primary, secondary } from "@/components/marketing/home/ui";
import { useCalm } from "@/components/marketing/home/use-calm";
import { DitherSeam } from "@/components/marketing/pricing/dither-seam";
import { PixelField } from "./pixel-field";
import { StoppedScene } from "./stopped-scene";

const WRAP = "mx-auto w-full max-w-[1360px] px-5 md:px-10";
const MAIL = "hello@uncoil.dev";
const ring = "focus-visible:outline-2 focus-visible:outline-offset-2";

/** The codes as pixel-field sources, kept stable so the field is sampled once. */
const CODES = { "404": { text: "404" }, "500": { text: "500" } } as const;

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

/** A pixel cross: the step where the run stopped. */
function Cross({ at }: { at: RefObject<SVGSVGElement | null> }) {
  return (
    <svg ref={at} viewBox="0 0 7 7" width={21} height={21} shapeRendering="crispEdges" aria-hidden="true">
      {[0, 1, 2, 3, 4, 5, 6].map((k) => (
        <g key={k}>
          <rect x={k} y={k} width="1" height="1" fill="#f4d44d" />
          <rect x={6 - k} y={k} width="1" height="1" fill="#f4d44d" />
        </g>
      ))}
    </svg>
  );
}

/** The run as a line: lit up to the step that stopped, dashed for the steps that never happened. */
function RunLine({ failedAt, cross }: { failedAt: number; cross: RefObject<SVGSVGElement | null> }) {
  const calm = useCalm();
  const share = (i: number) => (i / (STEPS.length - 1)) * 100;
  return (
    <div className="relative h-14" role="img" aria-label={`The page load stopped at step ${failedAt + 1} of ${STEPS.length}: ${STEPS[failedAt]}.`}>
      <span className="absolute inset-x-0 top-[10px] border-t border-dashed border-[#eceae3]/25" />
      <motion.span
        className="absolute left-0 top-[9px] h-[2px] bg-[#f4d44d]"
        initial={calm ? false : { width: 0 }}
        animate={{ width: `${share(failedAt)}%` }}
        transition={{ duration: DUR.slow, ease: EASE, delay: 0.3 }}
      />
      {STEPS.map((step, i) => {
        const failed = i === failedAt;
        const place = i === 0 ? "items-start" : i === STEPS.length - 1 ? "-translate-x-full items-end" : "-translate-x-1/2 items-center";
        return (
          <span key={step} className={`absolute top-0 flex flex-col gap-3 ${place}`} style={{ left: `${share(i)}%` }}>
            <span className="flex h-[21px] items-center">{failed ? <Cross at={cross} /> : <span className={`block size-[9px] ${i < failedAt ? "bg-[#f4d44d]" : "border border-[#eceae3]/40 bg-[#090909]"}`} />}</span>
            <span className={`hidden whitespace-nowrap sm:block ${LABEL} ${failed ? "text-[#f4d44d]" : "text-[#eceae3]/50"}`}>{step}</span>
          </span>
        );
      })}
    </div>
  );
}

type TopProps = {
  code: "404" | "500";
  reason: string;
  /** Index into STEPS of the step that stopped. */
  failedAt: number;
  title: string;
  body: string;
  detail?: ReactNode;
  actions: ReactNode;
  scene: "gap" | "bridge";
};

/** The night top: the code crumbling at its edge, what happened, and the path stopped under the broken step. */
function Top({ code, reason, failedAt, title, body, detail, actions, scene }: TopProps) {
  const cross = useRef<SVGSVGElement>(null);
  return (
    <section className="bg-[#090909] pt-10 text-[#eceae3] md:pt-14" aria-labelledby="status-title">
      <div className={WRAP}>
        <p className={`flex items-center gap-3 text-[#f4d44d] ${LABEL}`}>
          <span className="size-2 bg-[#f4d44d]" aria-hidden="true" />
          Error {code} · {reason}
        </p>
        <div className="mt-8 grid items-center gap-10 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:gap-16">
          <PixelField source={CODES[code]} cols={150} crumble label={`Error ${code}`} className="max-w-[660px]" />
          <div>
            <h1 id="status-title" className={H2}>{title}</h1>
            <p className={`mt-5 max-w-md text-[#eceae3]/70 ${BODY}`}>{body}</p>
            {detail}
            <div className="mt-8 flex flex-wrap gap-4">{actions}</div>
          </div>
        </div>
        <div className="mt-10 md:mt-12">
          <RunLine failedAt={failedAt} cross={cross} />
        </div>
      </div>
      <StoppedScene kind={scene} under={cross} at={failedAt / (STEPS.length - 1)} className="h-[180px] md:h-[228px]" />
    </section>
  );
}

/** A ruled sheet of boxes on cream; a box turns ink when pointed at. */
function Sheet({ children, cols }: { children: ReactNode; cols: "three" | "six" }) {
  return <ul className={`grid border-l-2 border-t-2 border-[#090909] ${cols === "six" ? "sm:grid-cols-2 lg:grid-cols-3" : "md:grid-cols-3"}`}>{children}</ul>;
}

const BOX = `group flex h-full min-h-[132px] items-start gap-5 p-6 text-left transition-colors duration-200 hover:bg-[#090909] hover:text-[#eceae3] ${ring} focus-visible:outline-[#090909]`;

function Box({ i, children }: { i: number; children: ReactNode }) {
  const calm = useCalm();
  return (
    <motion.li
      className="border-b-2 border-r-2 border-[#090909]"
      initial={calm ? false : { opacity: 0, y: 14 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.4 }}
      transition={{ duration: DUR.base, ease: EASE, delay: i * 0.06 }}
    >
      {children}
    </motion.li>
  );
}

function BoxText({ title, body }: { title: string; body: string }) {
  return (
    <span className="min-w-0">
      <span className="block font-pixel text-[1.75rem] leading-none tracking-[-0.05em]">{title}</span>
      <span className="mt-2 block text-[15px] leading-6 opacity-70">{body}</span>
    </span>
  );
}

/** The morning half under the top: a headline, a sheet of ways on, one line to the builder, and the path walked to its flag. */
function WayOn({ heading, lede, note, children }: { heading: string; lede: string; note: ReactNode; children: ReactNode }) {
  return (
    <section className="bg-[#eceae3] pt-6 text-[#090909] md:pt-10" aria-labelledby="way-on">
      <div className={WRAP}>
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.8fr)] lg:items-end lg:gap-16">
          <h2 id="way-on" className={H2}>{heading}</h2>
          <p className={`max-w-md text-[#090909]/70 lg:justify-self-end ${BODY}`}>{lede}</p>
        </div>
        <div className="mt-10 md:mt-12">{children}</div>
        <p className="mt-8 text-[15px] leading-6 text-[#090909]/70">{note}</p>
      </div>
      <TrailScene morning loop={false} target={0.86} flagAt={0.9} stars={0} relief={0.6} className="mt-10 h-[150px] md:h-[190px]" />
    </section>
  );
}

const mailLink = `border-b border-[#090909] text-[#090909] hover:bg-[#f4d44d] ${ring} focus-visible:outline-[#090909]`;

/** The page for an address with nothing behind it. */
export function NotFoundPage() {
  return (
    <div className="overflow-x-clip bg-[#090909]">
      <Top
        code="404"
        reason="page not found"
        failedAt={1}
        scene="gap"
        title="This run stops here."
        body="The page you asked for moved, never existed, or belongs to a project you can't open. Everything else is where you left it."
        actions={
          <>
            <Link href="/" className={primary("ink")}>
              Back home <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
            </Link>
            <Link href="/docs" className={secondary("ink")}>Read the docs</Link>
          </>
        }
      />
      <DitherSeam from="ink" to="cream" shape="steps" />
      <WayOn
        heading="Where were you headed?"
        lede="Most people who land here were looking for one of these."
        note={
          <>
            Followed a link that should have worked? Tell me which one at{" "}
            <a href={`mailto:${MAIL}?subject=Broken%20link`} className={mailLink}>{MAIL}</a> and I&apos;ll fix it.
          </>
        }
      >
        <Sheet cols="six">
          {WAYS_ON.map((way, i) => (
            <Box key={way.href} i={i}>
              <Link href={way.href} className={BOX}>
                <PageIcon menu={way.icon[0]} index={way.icon[1]} />
                <BoxText title={way.title} body={way.body} />
              </Link>
            </Box>
          ))}
        </Sheet>
      </WayOn>
    </div>
  );
}

/** The page for a crash while rendering. `reference` is the id the crash was logged under. */
export function ErrorPage({ reference, onRetry }: { reference?: string; onRetry: () => void }) {
  const subject = encodeURIComponent(reference ? `Error on uncoil.dev (ref ${reference})` : "Error on uncoil.dev");
  return (
    <div className="overflow-x-clip bg-[#090909]" role="alert">
      <Top
        code="500"
        reason="our mistake"
        failedAt={3}
        scene="bridge"
        title="Something broke on our side."
        body="That one's on us. It has been logged, so there is nothing you need to send. Trying again often does it."
        detail={reference ? <p className={`mt-4 text-[#eceae3]/50 ${LABEL}`}>ref {reference}</p> : null}
        actions={
          <>
            <button type="button" onClick={onRetry} className={primary("ink")}>Try again</button>
            <Link href="/" className={secondary("ink")}>Back home</Link>
          </>
        }
      />
      <DitherSeam from="ink" to="cream" shape="slope" />
      <WayOn
        heading="Three ways on."
        lede="Nothing you did caused this. Pick whichever gets you moving."
        note={
          <>
            Uncoil is built by one person. Mail to <a href={`mailto:${MAIL}?subject=${subject}`} className={mailLink}>{MAIL}</a> reaches me directly.
          </>
        }
      >
        <Sheet cols="three">
          <Box i={0}>
            <button type="button" onClick={onRetry} className={`w-full ${BOX}`}>
              <PageIcon menu="Solutions" index={2} />
              <BoxText title="Try again" body="Load the page once more. Most hiccups clear on the second go." />
            </button>
          </Box>
          <Box i={1}>
            <Link href="/status" className={BOX}>
              <PageIcon menu="Company" index={4} />
              <BoxText title="Check status" body="See whether something bigger is down right now." />
            </Link>
          </Box>
          <Box i={2}>
            <a href={`mailto:${MAIL}?subject=${subject}`} className={BOX}>
              <PageIcon menu="Company" index={5} />
              <BoxText title="Write to me" body={reference ? "The reference is already in the subject line." : "Say what you were doing and I'll look into it."} />
            </a>
          </Box>
        </Sheet>
      </WayOn>
    </div>
  );
}
