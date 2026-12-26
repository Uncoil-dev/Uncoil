"use client";

import { useEffect, useRef, useState, type FocusEvent } from "react";
import Image from "next/image";
import Link from "next/link";
import { motion, useInView, useScroll, useTransform } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { appHref } from "@/lib/app-links";
import { CopyPromptButton } from "@/components/marketing/home/copy-prompt";
import { LiveDashboard, PAPER } from "@/components/marketing/home/hero";
import { GRAIN, INK_GRID, InkMarks } from "@/components/marketing/home/paper";
import { Corners } from "@/components/marketing/home/rounds/broke-simple";
import { Band, DarkField } from "@/components/marketing/home/rounds/dark-field";
import { BODY, EASE, LABEL, primary, secondary } from "@/components/marketing/home/ui";
import { useCalm } from "@/components/marketing/home/use-calm";
import type { FeatureCopy } from "./feature-data";
import { ICONS, type IconName } from "./feature-icons";
import type { Box, FeatureShot } from "./feature-shots";

const Arrow = () => <ArrowRight className="size-4 transition-transform group-hover:translate-x-1 motion-reduce:transition-none" aria-hidden="true" />;
const WIDE = "mx-auto w-full max-w-[1360px]";

/** A headline whose closing full stop is yellow on a hard ink shadow, as on the homepage. */
function Stop({ text }: { text: string }) {
  const end = text.endsWith(".");
  return (
    <>
      {end ? text.slice(0, -1) : text}
      <span className="text-[#f4d44d] [text-shadow:3px_3px_0_#090909]">.</span>
    </>
  );
}

/** The hero sheet's own drafting marks: a ruler down the left edge and crop marks round the demo's corner. */
function HeroMarks() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 hidden md:block">
      <svg className="absolute left-0 top-0 h-full w-3" preserveAspectRatio="none">
        <defs>
          <pattern id="feature-ruler" width="12" height="24" patternUnits="userSpaceOnUse">
            <path d="M0 0.5 H12 M0 12.5 H5" stroke="rgba(9,9,9,0.28)" />
          </pattern>
        </defs>
        <rect width="12" height="100%" fill="url(#feature-ruler)" />
      </svg>
      <span className="absolute inset-y-0 left-3 w-px bg-[#090909]/25" />
      <div className="absolute left-1/2 top-0 h-full w-full max-w-[1362px] -translate-x-1/2 border-x border-[#090909]/[0.09]" />
      <svg className="absolute right-[4%] top-12 w-[220px]" viewBox="0 0 100 100">
        {[0, 14, 28].map((d) => (
          <path key={d} d={`M${d} 100 A${100 - d} ${100 - d} 0 0 1 100 ${d}`} fill="none" stroke="rgba(9,9,9,0.16)" strokeWidth="0.5" />
        ))}
        <path d="M100 0 V100 H0" fill="none" stroke="rgba(9,9,9,0.22)" strokeWidth="0.5" />
      </svg>
    </div>
  );
}

/** The top: the feature in one line, a way in, and the live demo open on this feature's screen, growing as it scrolls up. */
export function FeatureHero({ c }: { c: FeatureCopy }) {
  const calm = useCalm();
  const grow = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: grow, offset: ["start end", "start 0.15"] });
  const scale = useTransform(scrollYProgress, [0, 1], [0.8, 1]);
  const fade = (d: number) => ({ initial: { opacity: 0, y: 18 }, animate: { opacity: 1, y: 0 }, transition: calm ? { duration: 0 } : { duration: 0.9, delay: d, ease: EASE } });
  return (
    <section className="relative isolate overflow-hidden text-[#090909]" style={PAPER} aria-labelledby="feature-title">
      <span aria-hidden="true" className="pointer-events-none absolute inset-0 -z-20" style={GRAIN} />
      <HeroMarks />
      <div className={`relative ${WIDE} grid gap-8 px-5 pt-16 md:px-10 md:pt-24 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] lg:items-end lg:gap-16`}>
        <motion.h1 {...fade(0.05)} id="feature-title" className="max-w-[13ch] font-pixel text-[clamp(3rem,6.4vw,6.5rem)] normal-case leading-[0.88] tracking-[-0.07em]">
          <Stop text={c.headline} />
        </motion.h1>
        <div>
          <motion.p {...fade(0.18)} className="max-w-[34rem] text-base leading-7 text-[#090909]/75 md:text-lg md:leading-8">
            {c.lead}
          </motion.p>
          <motion.div {...fade(0.28)} className="mt-8 flex flex-col gap-4 sm:flex-row sm:items-center">
            <Link href={appHref("/sign-up")} className={`w-full sm:w-auto ${primary("cream")}`}>
              Start free <Arrow />
            </Link>
            <CopyPromptButton label="Or copy the setup prompt" className="inline-flex min-h-11 items-center gap-2 px-2 font-mono text-[11px] uppercase tracking-[0.14em] text-[#090909]/75 underline decoration-[#090909]/30 underline-offset-4 transition-colors hover:text-[#090909] focus-visible:outline-2 focus-visible:outline-[#090909]" />
          </motion.div>
        </div>
      </div>
      <motion.div
        initial={calm ? false : { opacity: 0, y: 60 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 1.1, delay: 0.45, ease: EASE }}
        className="relative mx-auto mt-12 w-full px-5 pb-16 md:mt-14 md:px-6 md:pb-20"
      >
        <motion.div ref={grow} style={calm ? undefined : { scale, transformOrigin: "50% 0%" }}>
          <LiveDashboard tabs={c.demo} />
        </motion.div>
      </motion.div>
    </section>
  );
}

/** A 12 by 12 pixel icon that builds itself once, pixel by pixel, when it scrolls into view. */
function FormingIcon({ name, play, size = 56 }: { name: IconName; play: boolean; size?: number }) {
  const cells = ICONS[name].flatMap((row, y) => [...row].flatMap((ch, x) => (ch === "#" || ch === "y" ? [{ x, y, yl: ch === "y" }] : [])));
  return (
    <svg viewBox="0 0 12 12" width={size} height={size} shapeRendering="crispEdges" className="shrink-0" aria-hidden="true">
      {cells.map((c, i) => (
        <motion.rect
          key={`${c.x}-${c.y}`}
          x={c.x}
          y={c.y}
          width={1}
          height={1}
          fill={c.yl ? "#f4d44d" : "currentColor"}
          initial={{ opacity: 0 }}
          animate={play ? { opacity: 1 } : undefined}
          // A fixed scatter, so the pixels arrive out of order but the same way on every visit.
          transition={{ duration: 0.12, delay: ((i * 37) % cells.length) * (0.9 / cells.length) }}
        />
      ))}
    </svg>
  );
}

/** True once the element is half in view, or at once for reduced motion. Plays once, then holds. */
function usePlay<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const seen = useInView(ref, { once: true, amount: 0.4 });
  const calm = useCalm();
  return { ref, play: seen || calm };
}

/** One run as seven steps: they arrive one by one, then the step the feature points at turns yellow. */
function RunCard({ c }: { c: FeatureCopy }) {
  const { ref, play } = usePlay<HTMLDivElement>();
  const hot = c.run.hot?.[0];
  const last = c.run.steps.length * 0.12 + 0.2;
  return (
    <div ref={ref} className="flex flex-col border border-[#eceae3]/12 bg-[#111110] p-5 md:p-6 lg:col-span-2">
      <p className={`text-[#eceae3]/55 ${LABEL}`}>{c.run.key}</p>
      <ol className="mt-5 grid flex-1 grid-cols-2 gap-1.5 sm:grid-cols-7 sm:gap-2" aria-label="The steps of one run">
        {c.run.steps.map((step, i) => (
          <motion.li
            key={i}
            initial={{ opacity: 0, y: 8 }}
            animate={play ? { opacity: 1, y: 0 } : undefined}
            transition={{ duration: 0.4, delay: i * 0.12, ease: EASE }}
            className="relative flex min-h-11 items-center border border-[#eceae3]/20 px-3 py-2 font-mono text-[11px] leading-4 text-[#eceae3]/80 sm:min-h-[92px] sm:items-end sm:px-2"
          >
            {i === hot && (
              <motion.span
                aria-hidden="true"
                className="absolute inset-0 bg-[#f4d44d] shadow-[4px_4px_0_0_#eceae3]"
                initial={{ opacity: 0 }}
                animate={play ? { opacity: 1 } : undefined}
                transition={{ duration: 0.35, delay: last }}
              />
            )}
            <span className={`relative ${i === hot ? "text-[#090909]" : ""}`}>{step}</span>
          </motion.li>
        ))}
      </ol>
      {c.run.hot && (
        <motion.p className="mt-5 text-[15px] leading-6 text-[#eceae3]" initial={{ opacity: 0 }} animate={play ? { opacity: 1 } : undefined} transition={{ duration: 0.5, delay: last + 0.3 }}>
          {c.run.hot[1]}
        </motion.p>
      )}
    </div>
  );
}

function ItemCard({ icon, title, body }: { icon: IconName; title: string; body: string }) {
  const { ref, play } = usePlay<HTMLDivElement>();
  return (
    <div ref={ref} className="flex flex-col border border-[#eceae3]/12 bg-[#111110] p-5 text-[#eceae3] md:p-6">
      <span className="flex items-center gap-3">
        <FormingIcon name={icon} play={play} />
      </span>
      <h3 className="mt-6 font-pixel text-[clamp(1.5rem,2vw,1.9rem)] leading-[0.95] tracking-[-0.05em]">{title}</h3>
      <p className="mt-2 text-[15px] leading-6 text-[#eceae3]/65">{body}</p>
    </div>
  );
}

/** What the feature adds to a run: one run drawn step by step, and four things inside, each card playing once. */
export function RunBento({ c }: { c: FeatureCopy }) {
  const [first, ...rest] = c.items;
  return (
    <section className="relative isolate bg-[#090909] px-5 py-14 text-[#eceae3] md:px-10 md:py-20" aria-labelledby="inside">
      <DarkField />
      <div className="relative mx-auto w-full max-w-[1280px]">
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:items-end lg:gap-12">
          <h2 id="inside" className="font-pixel text-[clamp(2.4rem,4.6vw,4.5rem)] leading-[0.9] tracking-[-0.06em] text-balance">{c.inside}</h2>
          <p className="max-w-[44ch] text-[16px] leading-7 text-[#eceae3]/70">{c.who}</p>
        </div>
        <div className="mt-10 grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          <RunCard c={c} />
          <ItemCard icon={first[0]} title={first[1]} body={first[2]} />
          {rest.map(([icon, title, body]) => (
            <ItemCard key={title} icon={icon} title={title} body={body} />
          ))}
        </div>
      </div>
    </section>
  );
}

const hole = (b: Box) => `M${b.x} ${b.y} V${b.y + b.h} H${b.x + b.w} V${b.y} Z`;

/**
 * How to read the feature: a night panel with the real screen hanging out of its bottom edge on a
 * yellow shadow. Three notes take turns once as it comes into view and move a yellow frame onto the
 * part of the screen each one is about; the rest dims. Pointing at or focusing a note picks it.
 */
export function ReadIt({ c, shot }: { c: FeatureCopy; shot: FeatureShot }) {
  const calm = useCalm();
  const [on, setOn] = useState(0);
  const [held, setHeld] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, { once: true, amount: 0.35 });
  const [toured, setToured] = useState(false);

  // One tour of the three notes, then it holds on the last one.
  useEffect(() => {
    if (!seen || held || calm || toured) return;
    const t = setTimeout(() => (on < shot.notes.length - 1 ? setOn(on + 1) : setToured(true)), 2600);
    return () => clearTimeout(t);
  }, [seen, held, calm, toured, on, shot.notes.length]);

  const pick = (i: number) => {
    setOn(i);
    setHeld(true);
  };
  const release = {
    onMouseLeave: () => setHeld(false),
    onBlur: (e: FocusEvent<HTMLElement>) => {
      if (!e.currentTarget.contains(e.relatedTarget)) setHeld(false);
    },
  };
  const frames = shot.notes[on][2];
  const [a, b] = [frames[0], frames[1] ?? { x: frames[0].x + frames[0].w, y: frames[0].y, w: 0, h: frames[0].h }];
  const move = { duration: calm ? 0 : 0.5, ease: EASE };
  const dim = `M0 0 H${shot.w} V${shot.h} H0 Z ${hole(a)} ${frames[1] ? hole(b) : ""}`;

  return (
    <section className="relative px-5 pb-12 pt-12 md:px-10 md:pb-16 md:pt-16" aria-labelledby="read-it">
      <div ref={ref} className={`relative ${WIDE} flow-root bg-[#090909] px-5 pt-10 text-[#eceae3] md:px-16 md:pt-14`}>
        <DarkField edges="top" />
        <Corners />
        <div className="relative z-10 grid gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-12">
          <h2 id="read-it" className="font-pixel text-[clamp(2.4rem,4.2vw,4.25rem)] leading-[0.9] tracking-[-0.07em] text-balance">{c.story}</h2>
          <div className="flex flex-col justify-between gap-6 lg:pb-2 lg:pt-3">
            <p className="max-w-[40ch] text-pretty text-lg leading-8 text-[#eceae3]/85">{shot.line}</p>
            <a href={appHref(c.demo[0][1])} className={`${primary("ink")} self-start`}>
              Open it in the demo <Arrow />
            </a>
          </div>
        </div>

        <ul className="relative z-10 mt-8 grid gap-x-8 gap-y-4 md:mt-10 md:grid-cols-3" {...release}>
          {shot.notes.map(([title, body], i) => (
            <li key={title} onMouseEnter={() => pick(i)} className={`border-t-2 pt-3 transition-[opacity,border-color] duration-300 motion-reduce:transition-none ${on === i ? "border-[#f4d44d]" : "border-[#eceae3]/15 opacity-60"}`}>
              <button type="button" aria-pressed={on === i} onClick={() => pick(i)} onFocus={() => pick(i)} className="text-left text-lg font-medium leading-7 text-[#eceae3] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f4d44d] md:text-xl">
                {title}
              </button>
              <p className="mt-1 text-[15px] leading-6 text-[#eceae3]/75">{body}</p>
            </li>
          ))}
        </ul>

        <motion.figure
          initial={calm ? false : { opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-80px" }}
          transition={{ duration: 0.7, ease: EASE, delay: 0.1 }}
          className="relative z-10 mx-auto -mb-16 mt-8 max-w-[1040px] shadow-[10px_10px_0_0_#f4d44d] md:-mb-20 md:mt-10"
        >
          <div className="relative bg-[#0d0f13]" style={{ aspectRatio: `${shot.w} / ${shot.h}` }}>
            <Image src={shot.src} alt={shot.alt} width={shot.w * 2} height={shot.h * 2} unoptimized className="block h-auto w-full" />
            <svg aria-hidden="true" viewBox={`0 0 ${shot.w} ${shot.h}`} preserveAspectRatio="none" className="pointer-events-none absolute inset-0 size-full">
              <motion.path initial={false} animate={{ d: dim }} transition={move} fill="rgba(9,9,9,0.55)" fillRule="evenodd" />
              {[a, b].map((f, k) => (
                <motion.rect key={k} initial={false} animate={{ x: f.x, y: f.y, width: f.w, height: f.h, opacity: f.w > 0 ? 1 : 0 }} transition={move} fill="none" stroke="#f4d44d" strokeWidth={2.5} vectorEffect="non-scaling-stroke" />
              ))}
            </svg>
          </div>
        </motion.figure>
      </div>
    </section>
  );
}

export type Related = { href: string; title: string; sub: string };

/** The last word, on ink: try this feature on the sample project, start free, or walk on to a neighbouring feature. */
export function FeatureClosing({ c, related }: { c: FeatureCopy; related: readonly Related[] }) {
  return (
    <section data-doc-grid="" style={INK_GRID} className="relative isolate z-10 overflow-x-clip px-5 pb-24 pt-16 text-[#eceae3] md:px-10 md:pb-32 md:pt-24" aria-labelledby="feature-close">
      <InkMarks marks="close" />
      <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 -bottom-[132px] h-[264px] overflow-hidden">
        <Band at="mid" seed={17} rows={22} />
      </span>
      <div className="relative z-10 mx-auto grid w-full max-w-[1280px] gap-14 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-20">
        <div>
          <h2 id="feature-close" className="font-pixel text-[clamp(2.6rem,5.2vw,5rem)] leading-[0.88] tracking-[-0.07em] text-balance">
            Try {c.name.toLowerCase()} on a real run<span className="text-[#f4d44d]">.</span>
          </h2>
          <p className={`mt-6 max-w-[30rem] text-[#eceae3]/75 ${BODY}`}>Open it on the sample project first, or start your own. Free to start, no card.</p>
          <div className="mt-10 flex flex-col items-start gap-4 sm:flex-row sm:flex-wrap sm:items-center">
            <a href={appHref(c.demo[0][1])} className={primary("ink")}>
              Open it in the demo <Arrow />
            </a>
            <Link href={appHref("/sign-up")} className={secondary("ink")}>
              Start free
            </Link>
          </div>
        </div>
        <nav aria-label="More of the product" className="lg:pt-3">
          <p className={`text-[#eceae3]/55 ${LABEL}`}>More of the product</p>
          <ul className="mt-5 border-t-2 border-[#eceae3]/40">
            {related.map(({ href, title, sub }) => (
              <li key={href} className="border-b-2 border-[#eceae3]/40">
                <Link href={href} className="group flex items-center justify-between gap-6 px-1 py-5 transition-[background-color,color,padding] hover:bg-[#eceae3] hover:px-5 hover:text-[#090909] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f4d44d]">
                  <span>
                    <span className="block font-pixel text-[1.9rem] leading-none tracking-[-0.05em]">{title}</span>
                    <span className="mt-2 block text-[15px] opacity-70">{sub}</span>
                  </span>
                  <Arrow />
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </section>
  );
}
