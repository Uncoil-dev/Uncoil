"use client";

import Link from "next/link";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { motion } from "framer-motion";
import { appHref } from "@/lib/app-links";
import { HeroMarks, PAPER } from "@/components/marketing/home/hero";
import { GRAIN } from "@/components/marketing/home/paper";
import { Shot } from "@/components/marketing/home/rounds/shot";
import {
  EASE,
  LABEL,
  primary,
  secondary,
} from "@/components/marketing/home/ui";
import { useCalm } from "@/components/marketing/home/use-calm";

/**
 * The top of the switch page, on the homepage's drafting sheet: the pixel headline with its
 * shadowed period, one sentence, two actions, and the real Tracing page your runs land on, on a
 * yellow hard shadow.
 */
export function SwitchHero() {
  const calm = useCalm();
  const fade = (d: number) =>
    calm
      ? {}
      : {
          initial: { opacity: 0, y: 18 },
          animate: { opacity: 1, y: 0 },
          transition: { duration: 0.9, delay: d, ease: EASE },
        };
  return (
    <section
      className="relative isolate overflow-hidden text-[#090909]"
      style={PAPER}
      aria-labelledby="sw-title"
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-20"
        style={GRAIN}
      />
      <HeroMarks />
      <div className="relative mx-auto grid w-full max-w-[1360px] gap-8 px-5 pt-16 md:px-10 md:pt-24 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] lg:items-end">
        <motion.h1
          {...fade(0.05)}
          id="sw-title"
          className="max-w-[11ch] font-pixel text-[clamp(3rem,7vw,7rem)] normal-case leading-[0.88] tracking-[-0.07em]"
        >
          Switch without a rewrite
          <span className="text-[#f4d44d] [text-shadow:3px_3px_0_#090909]">
            .
          </span>
        </motion.h1>
        <div className="lg:pb-2">
          <motion.p
            {...fade(0.18)}
            className="max-w-[34rem] text-base leading-7 text-[#090909]/75 md:text-lg md:leading-8"
          >
            Coming from Langfuse, LangSmith, Helicone or plain OpenTelemetry?
            Change a few lines, run both tools for a week, then turn the old one
            off.
          </motion.p>
          <motion.div
            {...fade(0.28)}
            className="mt-8 flex flex-col gap-4 sm:flex-row sm:items-center"
          >
            <Link
              href={appHref("/sign-up")}
              className={`w-full sm:w-auto ${primary("cream")}`}
            >
              Start free{" "}
              <ArrowRight
                className="size-4 transition-transform group-hover:translate-x-1"
                aria-hidden="true"
              />
            </Link>
            <Link
              href="/tools/ai-observability-cost-calculator"
              className={`w-full sm:w-auto ${secondary("cream")}`}
            >
              Compare your bill
            </Link>
          </motion.div>
        </div>
      </div>
      <motion.figure
        initial={calm ? false : { opacity: 0, y: 60 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 1.1, delay: 0.45, ease: EASE }}
        className="relative mx-auto mt-12 w-full max-w-[1360px] px-5 pb-16 md:mt-14 md:px-10 md:pb-24"
      >
        <div className="border-2 border-[#090909] bg-[#0c0c0b] shadow-[10px_10px_0_0_#f4d44d] md:shadow-[14px_14px_0_0_#f4d44d]">
          <div className="flex items-center justify-between gap-3 border-b-2 border-[#eceae3]/15 px-4 py-3 text-[#eceae3]">
            <span className={`text-[#eceae3]/70 ${LABEL}`}>
              Where your runs land · Tracing
            </span>
            <Link
              href={appHref("/demo/project/tracing")}
              className={`hidden items-center gap-1.5 text-[#eceae3]/60 hover:text-[#f4d44d] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f4d44d] sm:inline-flex ${LABEL}`}
            >
              Open the live demo{" "}
              <ArrowUpRight className="size-3.5" aria-hidden="true" />
            </Link>
          </div>
          <div className="hidden sm:block">
            <Shot
              src="/images/product-screens/tracing-2.webp"
              w={2000}
              h={985}
              crop={{ x: 370, y: 90, w: 1630, h: 450 }}
              alt="Uncoil's Tracing page in the demo project: 31.8K traces, a 5.3% error rate, latency, total cost and tokens, and a chart of runs over time."
            />
          </div>
          <Shot
            className="sm:hidden"
            src="/images/product-screens/tracing-2.webp"
            w={2000}
            h={985}
            crop={{ x: 395, y: 170, w: 790, h: 360 }}
            alt="Uncoil's Tracing page in the demo project: trace count, error rate and latency, and a chart of runs over time."
          />
        </div>
        <figcaption className={`mt-5 text-[#090909]/55 ${LABEL}`}>
          The Tracing page in the demo project
        </figcaption>
      </motion.figure>
    </section>
  );
}
