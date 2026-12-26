"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { motion, useInView } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { Icon } from "@/components/marketing/feature/feature-page";
import type { IconName } from "@/components/marketing/feature/feature-icons";
import { HeroMarks, PAPER } from "@/components/marketing/home/hero";
import { GRAIN } from "@/components/marketing/home/paper";
import { DarkField } from "@/components/marketing/home/rounds/dark-field";
import { EASE, H2, LABEL } from "@/components/marketing/home/ui";
import { useCalm } from "@/components/marketing/home/use-calm";

export type LegalPoint = { icon: IconName; label: string; title: string; body: string };
export type LegalDoc = { href: string; label: string; sub: string; icon: IconName };

const WRAP = "mx-auto w-full max-w-[1360px] px-5 md:px-10";
const ring = "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2";

/** The title with its closing period drawn yellow on a hard black shadow, as on the homepage. */
function Title({ text }: { text: string }) {
  const end = text.endsWith(".") ? text.slice(0, -1) : text;
  return (
    <>
      {end}
      <span className="text-[#f4d44d] [text-shadow:3px_3px_0_#090909]">.</span>
    </>
  );
}

/**
 * The top of a legal page on the homepage's drafting sheet: the pixel title and one sentence on
 * the left, a summary card on the right with the date the text last changed and the short version,
 * and the three documents as tiles underneath, the one being read filled in ink.
 */
export function LegalHero({
  title,
  description,
  updated,
  facts,
  summary,
  docs,
  current,
}: {
  title: string;
  description: string;
  updated: string;
  facts: string;
  summary: string;
  docs: readonly LegalDoc[];
  current: string;
}) {
  const calm = useCalm();
  const rise = (d: number, y = 18) => ({ initial: { opacity: 0, y }, animate: { opacity: 1, y: 0 }, transition: calm ? { duration: 0 } : { duration: 0.9, delay: d, ease: EASE } });
  return (
    <section className="relative isolate overflow-hidden text-[#090909]" style={PAPER} aria-labelledby="legal-title">
      <span aria-hidden="true" className="pointer-events-none absolute inset-0 -z-20" style={GRAIN} />
      <HeroMarks />
      <div className={`${WRAP} grid gap-10 pt-16 md:pt-24 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] lg:items-end lg:gap-16`}>
        <div>
          <motion.h1 {...rise(0.05)} id="legal-title" className="max-w-[13ch] font-pixel text-[clamp(2.9rem,6.4vw,6.25rem)] normal-case leading-[0.9] tracking-[-0.07em]">
            <Title text={title} />
          </motion.h1>
          <motion.p {...rise(0.18)} className="mt-6 max-w-[34rem] text-base leading-7 text-[#090909]/75 md:text-lg md:leading-8">
            {description}
          </motion.p>
        </div>
        <motion.aside {...rise(0.3, 30)} aria-label="Summary" className="border-2 border-[#090909] bg-[#eceae3] shadow-[8px_8px_0_0_#090909]">
          <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2 border-b-2 border-[#090909] px-6 py-4 md:px-7">
            <p>
              <span className={`block text-[#090909]/60 ${LABEL}`}>Last updated</span>
              <time className="mt-1 block font-pixel text-[1.9rem] leading-none tracking-[-0.05em]">{updated}</time>
            </p>
            <p className={`text-[#090909]/60 ${LABEL}`}>{facts}</p>
          </div>
          <div className="px-6 py-5 md:px-7 md:py-6">
            <p className={`text-[#090909]/60 ${LABEL}`}>The short version</p>
            <p className="mt-3 text-[17px] leading-7">{summary}</p>
          </div>
        </motion.aside>
      </div>

      <nav aria-label="Legal documents" className={`${WRAP} pb-16 pt-12 md:pb-20 md:pt-16`}>
        <ul className="grid gap-4 md:grid-cols-3 md:gap-6">
          {docs.map((doc, i) => {
            const here = doc.href === current;
            return (
              <motion.li key={doc.href} {...rise(0.45 + i * 0.1, 30)} className="flex">
                <Link
                  href={doc.href}
                  aria-current={here ? "page" : undefined}
                  className={`group flex w-full items-center gap-5 border-2 border-[#090909] p-5 transition-[transform,box-shadow,background-color,color] duration-200 md:p-6 ${ring} focus-visible:outline-[#090909] ${
                    here
                      ? "bg-[#090909] text-[#eceae3] shadow-[6px_6px_0_0_#f4d44d]"
                      : "bg-[#eceae3] shadow-[6px_6px_0_0_#090909] hover:-translate-x-0.5 hover:-translate-y-0.5 hover:shadow-[9px_9px_0_0_#090909]"
                  }`}
                >
                  <Icon name={doc.icon} size={44} />
                  <span className="min-w-0">
                    <span className="block font-pixel text-[1.6rem] leading-none tracking-[-0.05em]">{doc.label}</span>
                    <span className="mt-2 block text-[15px] opacity-70">{here ? "Reading now" : doc.sub}</span>
                  </span>
                  {here ? null : <ArrowRight className="ml-auto size-4 shrink-0 transition-transform group-hover:translate-x-1 motion-reduce:transition-none" aria-hidden="true" />}
                </Link>
              </motion.li>
            );
          })}
        </ul>
      </nav>
    </section>
  );
}

/**
 * The short version on ink: a big heading on the left and the key points as a list on the right,
 * each point drawing in once, top to bottom, when it scrolls into view.
 */
export function InShort({ points, edges = "both" }: { points: readonly LegalPoint[]; edges?: "both" | "top" }) {
  const calm = useCalm();
  return (
    <section className="relative isolate overflow-hidden bg-[#090909] text-[#eceae3]" aria-labelledby="key-points">
      <DarkField edges={edges} />
      <div className={`${WRAP} relative grid gap-10 pt-20 md:pt-28 ${edges === "top" ? "pb-16 md:pb-20" : "pb-20 md:pb-28"} lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-20`}>
        <div>
          <h2 id="key-points" className={H2}>In short.</h2>
          <p className="mt-6 max-w-[26rem] text-base leading-7 text-[#eceae3]/70 md:text-lg md:leading-8">The points that matter most. The full text is further down the page.</p>
        </div>
        <ol className="border-t-2 border-[#eceae3]/25">
          {points.map((p, i) => (
            <motion.li
              key={p.title}
              initial={calm ? false : { opacity: 0, x: 24 }}
              whileInView={{ opacity: 1, x: 0 }}
              viewport={{ once: true, amount: 0.6 }}
              transition={{ duration: 0.7, delay: i * 0.15, ease: EASE }}
              className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-5 gap-y-2 border-b-2 border-[#eceae3]/25 py-6 md:grid-cols-[auto_11rem_minmax(0,1fr)] md:items-baseline md:gap-x-8 md:py-8"
            >
              <span className="row-span-2 self-start text-[#eceae3] md:row-span-1"><Icon name={p.icon} size={40} /></span>
              <span className={`text-[#eceae3]/60 ${LABEL}`}>{p.label}</span>
              <span className="col-start-2 md:col-start-3">
                <h3 className="font-pixel text-[clamp(1.6rem,2.4vw,2.2rem)] leading-[0.95] tracking-[-0.05em]">{p.title}</h3>
                <p className="mt-2 text-[15px] leading-6 text-[#eceae3]/75">{p.body}</p>
              </span>
            </motion.li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/**
 * Where the data goes, as a diagram on ink: stops left to right on one line. When it scrolls into
 * view a yellow square runs the line once and each stop lights as it arrives, then all stay lit.
 */
export function LegalFlow({ title, stops }: { title: string; stops: readonly LegalPoint[] }) {
  const calm = useCalm();
  const ref = useRef<HTMLOListElement>(null);
  const seen = useInView(ref, { once: true, amount: 0.5 });
  const [lit, setLit] = useState(-1);
  const all = stops.length - 1;
  useEffect(() => {
    if (calm || !seen) return;
    const timers = stops.map((_, i) => window.setTimeout(() => setLit(i), 300 + i * 900));
    return () => timers.forEach(window.clearTimeout);
  }, [seen, calm, stops]);
  const at = calm ? all : Math.max(0, lit);
  return (
    <section className="relative isolate overflow-hidden bg-[#090909] text-[#eceae3]" aria-labelledby="data-flow">
      <DarkField edges="bottom" />
      <div className={`${WRAP} relative pb-20 pt-4 md:pb-28`}>
        <h2 id="data-flow" className={`max-w-3xl ${H2}`}>{title}</h2>
        <div className="relative mt-12 md:mt-16">
          <div aria-hidden="true" className="absolute left-[16.66%] right-[16.66%] top-[34px] hidden h-0.5 bg-[#eceae3]/25 lg:block">
            <motion.span
              className="absolute -top-[5px] size-3 bg-[#f4d44d]"
              initial={false}
              animate={{ left: `calc(${(at / Math.max(1, all)) * 100}% - 6px)`, opacity: lit < 0 && !calm ? 0 : 1 }}
              transition={{ duration: calm ? 0 : 0.8, ease: EASE }}
            />
          </div>
          <ol ref={ref} className="grid gap-5 lg:grid-cols-3 lg:gap-8">
            {stops.map((s, i) => {
              const on = i <= lit || calm;
              return (
                <li key={s.title} className="flex flex-col items-start lg:items-center lg:text-center">
                  <span className={`relative z-10 grid size-[70px] place-items-center border-2 bg-[#090909] transition-colors duration-500 ${on ? "border-[#f4d44d] text-[#eceae3]" : "border-[#eceae3]/30 text-[#eceae3]/45"}`}>
                    <Icon name={s.icon} size={40} />
                  </span>
                  <span className={`mt-5 text-[#eceae3]/60 ${LABEL}`}>{s.label}</span>
                  <h3 className="mt-2 font-pixel text-[clamp(1.6rem,2.4vw,2.2rem)] leading-[0.95] tracking-[-0.05em]">{s.title}</h3>
                  <p className={`mt-3 max-w-[30ch] text-[15px] leading-6 transition-opacity duration-500 ${on ? "text-[#eceae3]/80" : "text-[#eceae3]/45"}`}>{s.body}</p>
                </li>
              );
            })}
          </ol>
        </div>
      </div>
    </section>
  );
}

/**
 * The contents list beside the full text. On wide screens it sticks beside the sheet and marks the
 * section being read; on phones it folds into one "Jump to a section" row.
 */
export function LegalIndex({ items }: { items: readonly { id: string; title: string }[] }) {
  const [active, setActive] = useState(items[0]?.id);
  useEffect(() => {
    const els = items.map((item) => document.getElementById(item.id)).filter((el): el is HTMLElement => Boolean(el));
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) setActive(visible[0].target.id);
      },
      { rootMargin: "-20% 0px -65% 0px" },
    );
    els.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [items]);
  const list = (
    <ol className="border-l-2 border-t-2 border-[#090909]">
      {items.map((item, i) => (
        <li key={item.id}>
          <a
            href={`#${item.id}`}
            aria-current={active === item.id ? "true" : undefined}
            className={`flex items-baseline gap-3 border-b-2 border-r-2 border-[#090909] px-4 py-3 text-[15px] leading-5 transition-colors duration-200 ${ring} focus-visible:outline-[#090909] ${
              active === item.id ? "bg-[#090909] text-[#eceae3]" : "bg-[#eceae3] hover:bg-[#090909]/[0.07]"
            }`}
          >
            <span className="font-mono text-[11px] opacity-55">{i + 1}</span>
            {item.title}
          </a>
        </li>
      ))}
    </ol>
  );
  return (
    <nav aria-label="On this page">
      <details className="group lg:hidden">
        <summary className={`flex min-h-11 cursor-pointer list-none items-center justify-between border-2 border-[#090909] bg-[#eceae3] px-4 ${LABEL} text-[11px]`}>
          Jump to a section
          <span aria-hidden="true" className="text-base transition-transform group-open:rotate-45">+</span>
        </summary>
        <div className="mt-2">{list}</div>
      </details>
      <div className="hidden lg:block">
        <p className={`text-[#090909]/60 ${LABEL}`}>On this page</p>
        <div className="mt-4">{list}</div>
      </div>
    </nav>
  );
}
