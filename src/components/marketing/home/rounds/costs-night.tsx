"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { motion } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { useCalm } from "../use-calm";
import { Corners, EASE } from "./broke-simple";

const SRC = "/images/product-screens/costs-2.webp";

/** Each tab, its line, and how far the real Costs screen zooms in, from which corner. */
const TABS = [
  { name: "Per run", line: "Every model call is priced as it happens and added to its run.", scale: 1.5, origin: "0% 6%" },
  { name: "Per day", line: "A bar for each day, so you see the day the bill jumped.", scale: 1.3, origin: "50% 40%" },
  { name: "Per model", line: "Which model takes most of the bill, with its calls and tokens.", scale: 1.7, origin: "0% 100%" },
  { name: "Per agent", line: "What one run costs in each of your agents.", scale: 1.7, origin: "100% 100%" },
] as const;

/** The panel's own texture: faint ledger rows with a double margin rule, like an account book. */
const LEDGER = {
  backgroundImage: [
    "linear-gradient(90deg, transparent 0 calc(8% - 1px), rgba(236,234,227,0.12) calc(8% - 1px) 8%, transparent 8% calc(8% + 4px), rgba(236,234,227,0.12) calc(8% + 4px) calc(8% + 5px), transparent calc(8% + 5px))",
    "repeating-linear-gradient(180deg, transparent 0 31px, rgba(236,234,227,0.06) 31px 32px)",
  ].join(","),
} as const;

/**
 * Costs. One big dark panel ruled like an account book holds the heading, a line and the demo
 * button, with tabs under them. The real Costs screen hangs out of the panel's bottom edge on a
 * yellow hard shadow; each tab zooms it into its part. The tabs step on by themselves.
 */
export function CostsNight() {
  const [on, setOn] = useState(0);
  const [held, setHeld] = useState(false);
  const calm = useCalm();

  useEffect(() => {
    if (held || calm) return;
    const t = setInterval(() => setOn((i) => (i + 1) % TABS.length), 3600);
    return () => clearInterval(t);
  }, [held, calm]);

  const tab = TABS[on];
  const pick = (i: number) => {
    setOn(i);
    setHeld(true);
  };

  return (
    <section className="px-5 pb-40 pt-24 md:px-10 md:pb-52 md:pt-32" aria-labelledby="costs-title">
      <div className="relative mx-auto flow-root w-full max-w-[1360px] bg-[#090909] px-6 pt-16 text-[#eceae3] md:px-16 md:pt-24">
        <span aria-hidden="true" className="absolute inset-0" style={LEDGER} />
        <Corners />
        <div className="relative grid items-end gap-8 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
          <h2 id="costs-title" className="font-pixel text-[clamp(3rem,6.4vw,6.5rem)] leading-[0.88] tracking-[-0.06em] text-balance">
            See what every run costs.
          </h2>
          <div className="lg:pb-3">
            <p className="max-w-[40ch] text-lg leading-8 text-[#eceae3]/80">Uncoil prices every model call as it happens, so you always know where the money goes.</p>
            <Link
              href="/demo/project"
              className="mt-6 inline-flex min-h-12 items-center gap-2 bg-[#f4d44d] px-6 text-[15px] text-[#090909] shadow-[5px_5px_0_0_#eceae3] transition-transform duration-200 hover:-translate-x-0.5 hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-current"
            >
              Open the demo <ArrowRight aria-hidden="true" className="size-4" />
            </Link>
          </div>
        </div>

        <div className="relative mt-14 flex flex-wrap items-center gap-x-6 gap-y-3 md:mt-16" role="tablist" aria-label="Costs views" onMouseLeave={() => setHeld(false)}>
          {TABS.map((t, i) => (
            <button
              key={t.name}
              type="button"
              role="tab"
              aria-selected={on === i}
              onClick={() => pick(i)}
              onMouseEnter={() => pick(i)}
              className={`border-b-2 pb-1.5 text-lg transition-[color,border-color] duration-300 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#eceae3] ${on === i ? "border-[#f4d44d] text-[#eceae3]" : "border-transparent text-[#eceae3]/45 hover:text-[#eceae3]/80"}`}
            >
              {t.name}
            </button>
          ))}
          <p aria-live="polite" className="w-full text-[15px] text-[#eceae3]/65 md:ml-auto md:w-auto">
            {tab.line}
          </p>
        </div>

        <motion.div
          initial={calm ? false : { opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-80px" }}
          transition={{ duration: 0.7, ease: EASE, delay: 0.1 }}
          className="relative -mb-28 mt-8 shadow-[10px_10px_0_0_#f4d44d] md:-mb-36"
        >
          <div className="relative aspect-[2000/1101] overflow-hidden bg-[#0b0d10]">
            <motion.div initial={false} animate={{ scale: tab.scale }} transition={{ duration: calm ? 0 : 0.9, ease: EASE }} style={{ transformOrigin: tab.origin }} className="absolute inset-0">
              <Image
                src={SRC}
                alt="The Costs screen: total cost, cost per trace, a bar for each day, and the spend split by model and by agent."
                width={2000}
                height={1101}
                sizes="(min-width: 1360px) 1230px, 100vw"
                className="block h-auto w-full"
              />
            </motion.div>
          </div>
        </motion.div>
      </div>
    </section>
  );
}
