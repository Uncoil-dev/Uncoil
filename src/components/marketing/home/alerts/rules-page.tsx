"use client";

import Image from "next/image";
import { motion } from "framer-motion";
import { AFTER_HEADLINE, DUR, EASE, LABEL, SECTION, WRAP } from "../ui";
import { AlertsHead } from "./head";

// Notes laid on the real alerts page, in percent of the cropped picture.
const NOTES = [
  { x: 24, y: 15, text: "The line it watches", tone: "ink" },
  { x: 60, y: 15, text: "Where it pings you", tone: "ink" },
  { x: 30, y: 63, text: "One ping when it starts, one when it ends", tone: "yellow" },
] as const;

const FACTS = [
  { t: "Failed runs, spend, slow answers", d: "Pick a number and a time window. Uncoil checks it for you." },
  { t: "Email, Slack, Teams, Discord, webhook", d: "Each rule sends where your team already looks." },
  { t: "No flood", d: "It pings once when the line is crossed and once when it is back to normal. Snooze it or set quiet hours." },
] as const;

/** Take 2: the real alerts page with three plain notes, beside the three things it does. */
export function RulesPage() {
  return (
    <section className={`bg-[#eceae3] text-[#090909] ${SECTION}`} aria-labelledby="alerts-2-title">
      <div className={WRAP}>
        <AlertsHead id="alerts-2-title" title="Hear about it before your users do.">
          Set a few rules once. Uncoil watches every run and tells you when one goes over the line. On Pro.
        </AlertsHead>
        <div className={`${AFTER_HEADLINE} grid gap-10 lg:grid-cols-[18rem_1fr]`}>
          <ol className="flex flex-col gap-7">
            {FACTS.map((f, i) => (
              <li key={f.t} className="border-l-4 border-[#090909] pl-4">
                <span className={`block text-black/55 ${LABEL}`}>{String(i + 1).padStart(2, "0")}</span>
                <span className="mt-1 block font-pixel text-[clamp(1.4rem,2vw,1.8rem)] leading-[0.95] tracking-[-0.05em]">{f.t}</span>
                <span className="mt-2 block text-[15px] leading-6 text-black/75">{f.d}</span>
              </li>
            ))}
          </ol>
          <motion.figure className="self-start border-2 border-[#090909] bg-[#090909] shadow-[8px_8px_0_0_#090909]"
            initial={{ opacity: 0, y: 24 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: "-80px" }} transition={{ duration: DUR.base, ease: EASE }}>
            <div className="relative aspect-[2000/740] overflow-hidden">
              <Image src="/images/product-screens/alerts-2.webp" alt="The alerts page: four rules with what they watch and where they send, and recent alerts with when each fired and was resolved." width={2000} height={952} sizes="(min-width: 1280px) 960px, 100vw" className="block h-auto w-full" />
              {NOTES.map((n, i) => (
                <motion.span key={n.text} aria-hidden="true" className={`absolute hidden -translate-y-1/2 border-2 border-[#090909] px-3 py-1.5 shadow-[3px_3px_0_0_#090909] md:block ${n.tone === "yellow" ? "bg-[#f4d44d] text-black" : "bg-[#eceae3] text-black"} ${LABEL}`}
                  style={{ left: `${n.x}%`, top: `${n.y}%` }} initial={{ opacity: 0, scale: 0.85 }} whileInView={{ opacity: 1, scale: 1 }} viewport={{ once: true }} transition={{ delay: 0.4 + i * 0.15, duration: DUR.fast, ease: EASE }}>
                  {n.text}
                </motion.span>
              ))}
            </div>
            <figcaption className={`flex justify-between px-4 py-3 text-[#eceae3]/55 ${LABEL}`}><span>Alerts · support-agent</span><span>Example data</span></figcaption>
          </motion.figure>
        </div>
      </div>
    </section>
  );
}
