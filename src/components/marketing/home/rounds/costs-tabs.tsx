"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { motion } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { H2 } from "../ui";
import { useCalm } from "../use-calm";
import { EASE } from "./broke-simple";

const SRC = "/images/product-screens/costs-2.webp";

/** Each tab, its one line, and where it sits on the Costs screen (2000 x 1101), in percent. */
const TABS = [
  { name: "Per run", line: "Every model call is priced as it happens and added to its run.", spot: { left: 1.3, top: 10.2, width: 97.4, height: 13.4 } },
  { name: "Per day", line: "A bar for each day, so you see the day the bill jumped.", spot: { left: 1.3, top: 25.8, width: 97.4, height: 29.7 } },
  { name: "Per model", line: "Which model takes most of the bill, with calls and tokens.", spot: { left: 1.3, top: 57.8, width: 48.1, height: 40.2 } },
  { name: "Per agent", line: "What one run costs in each of your agents.", spot: { left: 50.6, top: 57.8, width: 48.1, height: 40.2 } },
] as const;

/** A crop mark: two short lines crossing just outside a corner of the frame. */
function Cross({ className }: { className: string }) {
  return (
    <span aria-hidden="true" className={`absolute size-5 ${className}`}>
      <span className="absolute left-1/2 top-0 h-full w-px bg-[#090909]" />
      <span className="absolute left-0 top-1/2 h-px w-full bg-[#090909]" />
    </span>
  );
}

/**
 * Costs. A thin ruled frame with crop marks at its corners. Inside: a row of tabs and a button,
 * one line for the open tab, a rule, then the real Costs screen. The open tab moves a yellow
 * frame to its part of the screen; the tabs step on by themselves until one is picked.
 */
export function CostsTabs() {
  const [on, setOn] = useState(0);
  const [held, setHeld] = useState(false);
  const calm = useCalm();

  useEffect(() => {
    if (held || calm) return;
    const t = setInterval(() => setOn((i) => (i + 1) % TABS.length), 3400);
    return () => clearInterval(t);
  }, [held, calm]);

  const tab = TABS[on];
  const pick = (i: number) => {
    setOn(i);
    setHeld(true);
  };

  return (
    <section className="px-5 py-20 text-[#090909] md:px-10 md:py-28" aria-labelledby="costs-title">
      <div className="mx-auto w-full max-w-[1120px]">
        <h2 id="costs-title" className={H2}>
          See what every run costs.
        </h2>
        <p className="mt-6 max-w-[46ch] text-lg leading-8 text-black/75">Uncoil prices every model call as it happens, so you always know where the money goes.</p>

        <div className="relative mt-14 border border-[#090909]/35 md:mt-16">
          <Cross className="-left-2.5 -top-2.5" />
          <Cross className="-right-2.5 -top-2.5" />
          <Cross className="-bottom-2.5 -left-2.5" />
          <Cross className="-bottom-2.5 -right-2.5" />

          <div className="flex flex-wrap items-center justify-between gap-4 px-4 pt-4 md:px-5 md:pt-5">
            <div role="tablist" aria-label="Costs views" className="flex flex-wrap items-center">
              {TABS.map((t, i) => (
                <span key={t.name} className="flex items-center">
                  {i > 0 && <span aria-hidden="true" className="mx-1.5 h-5 w-px bg-[#090909]/25" />}
                  <button
                    type="button"
                    role="tab"
                    aria-selected={on === i}
                    onClick={() => pick(i)}
                    className={`border px-2.5 py-1 text-[17px] transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${
                      on === i ? "border-[#090909] bg-[#eceae3] font-medium" : "border-transparent text-black/60 hover:text-black"
                    }`}
                  >
                    {t.name}
                  </button>
                </span>
              ))}
            </div>
            <Link
              href="/demo/project"
              className="inline-flex min-h-10 items-center gap-2 border border-[#090909] bg-[#f4d44d] px-4 text-[15px] shadow-[3px_3px_0_0_#090909] transition-transform duration-200 hover:-translate-x-0.5 hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#090909]"
            >
              Open the demo <ArrowRight aria-hidden="true" className="size-4" />
            </Link>
          </div>
          <p aria-live="polite" className="px-4 pb-4 pt-3 text-[15px] text-black/70 md:px-5 md:pb-5">
            {tab.line}
          </p>

          <div className="relative border-t border-[#090909]/35 p-4 md:p-5">
            <Cross className="-left-2.5 -top-2.5" />
            <Cross className="-right-2.5 -top-2.5" />
            <motion.div
              initial={calm ? false : { opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: "-80px" }}
              transition={{ duration: 0.7, ease: EASE }}
              className="relative overflow-hidden border border-[#090909] shadow-[8px_8px_0_0_#090909]"
            >
              <Image
                src={SRC}
                alt="The Costs screen: total cost, cost per trace, a bar for each day, and the spend split by model and by agent."
                width={2000}
                height={1101}
                sizes="(min-width: 1200px) 1080px, 100vw"
                className="block h-auto w-full"
              />
              <motion.span
                aria-hidden="true"
                initial={false}
                animate={{ left: `${tab.spot.left}%`, top: `${tab.spot.top}%`, width: `${tab.spot.width}%`, height: `${tab.spot.height}%` }}
                transition={{ duration: 0.6, ease: EASE }}
                className="absolute border-2 border-[#f4d44d] shadow-[0_0_0_9999px_rgba(9,9,9,0.3)]"
              />
            </motion.div>
          </div>
        </div>
      </div>
    </section>
  );
}
