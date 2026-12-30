"use client";

import Link from "next/link";
import { motion } from "framer-motion";
import { ArrowUpRight } from "lucide-react";
import { appHref } from "@/lib/app-links";
import { HeroMarks, PAPER } from "@/components/marketing/home/hero";
import { GRAIN } from "@/components/marketing/home/paper";
import { EASE, LABEL } from "@/components/marketing/home/ui";
import { useCalm } from "@/components/marketing/home/use-calm";
import { ROUTES } from "./contact-data";
import { BUG, CASE, PixelIcon, SHIELD } from "./contact-icons";

const ICONS = [BUG, CASE, SHIELD] as const;

/**
 * The top of the contact page, on the homepage's drafting sheet: the pixel headline with its
 * shadowed period and one sentence, then the three inboxes as big tiles right under it. The free
 * answer about one failure is the one yellow box. Each tile is a mailto link with its subject already filled in.
 */
export function ContactHero() {
  const calm = useCalm();
  const rise = (d: number, y = 18) => ({ initial: { opacity: 0, y }, animate: { opacity: 1, y: 0 }, transition: calm ? { duration: 0 } : { duration: 0.9, delay: d, ease: EASE } });
  return (
    <section className="relative isolate overflow-hidden text-[#090909]" style={PAPER} aria-labelledby="contact-title">
      <span aria-hidden="true" className="pointer-events-none absolute inset-0 -z-20" style={GRAIN} />
      <HeroMarks />
      <div className="relative mx-auto grid w-full max-w-[1360px] gap-6 px-5 pt-16 md:px-10 md:pt-24 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:items-end">
        <motion.h1 {...rise(0.05)} id="contact-title" className="max-w-[11ch] font-pixel text-[clamp(3rem,7vw,7rem)] normal-case leading-[0.88] tracking-[-0.07em]">
          Bring the messy agent<span className="text-[#f4d44d] [text-shadow:3px_3px_0_#090909]">.</span>
        </motion.h1>
        <motion.div {...rise(0.18)} className="lg:pb-2">
          <p className="max-w-[34rem] text-base leading-7 text-[#090909]/75 md:text-lg md:leading-8">
            Pick the inbox that owns your question. Each tile opens a plain email with the right subject already filled in. No form maze.
          </p>
          <Link
            href={appHref("/demo/project")}
            className="mt-5 inline-flex min-h-11 items-center gap-2 font-mono text-[11px] uppercase tracking-[0.14em] text-[#090909]/75 underline decoration-[#090909]/30 underline-offset-4 transition-colors hover:text-[#090909] focus-visible:outline-2 focus-visible:outline-[#090909]"
          >
            Or inspect the demo first <ArrowUpRight className="size-4" aria-hidden="true" />
          </Link>
        </motion.div>
      </div>

      <ul className="relative mx-auto mt-10 grid w-full max-w-[1360px] gap-6 px-5 pb-16 md:mt-14 md:gap-8 md:px-10 md:pb-24 lg:grid-cols-[1.3fr_1fr_1fr]" aria-label="Three inboxes">
        {ROUTES.map((r, i) => (
          <motion.li key={r.title} {...rise(0.4 + i * 0.12, 40)} className="flex">
            <a
              href={r.href}
              className={`group flex w-full flex-col justify-between gap-8 border-2 border-[#090909] p-6 shadow-[6px_6px_0_0_#090909] transition-[transform,box-shadow,background-color,color] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] hover:-translate-x-0.5 hover:-translate-y-0.5 hover:shadow-[9px_9px_0_0_#090909] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#090909] md:p-7 ${
                r.featured ? "bg-[#f4d44d]" : "bg-[#eceae3] hover:bg-[#090909] hover:text-[#eceae3]"
              }`}
            >
              <div>
                <PixelIcon icon={ICONS[i]} className="size-9" line="currentColor" />
                <h2 className="mt-5 font-pixel text-[clamp(1.9rem,2.8vw,2.75rem)] leading-[0.92] tracking-[-0.06em]">{r.title}</h2>
                <p className="mt-3 max-w-[38ch] text-[15px] leading-6 opacity-75">{r.line}</p>
              </div>
              <div>
                <dl className="border-t-2 border-current/20 pt-4 font-mono text-[12px] leading-6">
                  <div className="flex gap-3"><dt className="w-16 shrink-0 opacity-55">To</dt><dd className="min-w-0 break-words">{r.to}</dd></div>
                  <div className="flex gap-3"><dt className="w-16 shrink-0 opacity-55">Subject</dt><dd className="min-w-0 break-words">{r.subject}</dd></div>
                </dl>
                <span className={`mt-5 flex items-center gap-2 ${LABEL} text-[11px]`}>
                  {r.action}
                  <ArrowUpRight className="size-4 transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" aria-hidden="true" />
                </span>
              </div>
            </a>
          </motion.li>
        ))}
      </ul>
    </section>
  );
}
