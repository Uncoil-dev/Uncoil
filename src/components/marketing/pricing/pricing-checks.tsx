"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { motion, useInView } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { AI_CHECK_LEVEL_PRICES, AI_CHECK_PACKS, AI_CHECKS_ON_SALE } from "@/lib/ai-check-packs";
import { BOUGHT_CHECK_MAX_USD, AI_ACCOUNT_USD_PER_MONTH, AI_BUDGET_USD_PER_MONTH, FREE_AI_CHECKS_PER_DAY, INCLUDED_AI_CHECKS_PER_MONTH } from "@/lib/plan-limits";
import { Shot } from "@/components/marketing/home/rounds/shot";
import { Corners } from "@/components/marketing/home/rounds/broke-simple";
import { useCalm } from "@/components/marketing/home/use-calm";
import { EASE, LABEL } from "@/components/marketing/home/ui";

/** The real Billing page, with and without the parts for buying checks. */
const SHOT = AI_CHECKS_ON_SALE
  ? { src: "/images/product-screens/ai-checks-2.webp", w: 2048, h: 1474, crop: { x: 0, y: 0, w: 2048, h: 1090 }, alt: "The AI checks part of the Billing page: 5,960 of 7,000 checks used this month, 1,040 left on the plan, 8,420 top-up checks left, a monthly level of 5,000 more for $5, one-time packs of 10,000, 30,000 and 70,000, and checks per day over the last 30 days." }
  : { src: "/images/product-screens/ai-checks-included.webp", w: 2048, h: 830, crop: { x: 0, y: 0, w: 2048, h: 830 }, alt: "The AI checks part of the Billing page: 1,460 of 2,000 included checks used this month, 540 left on the plan, reset on the 1st of next month, and checks per day over the last 30 days." };
const CROP = SHOT.crop;
const n = (v: number) => v.toLocaleString("en-US");
const dollars = (cents: number) => `$${cents / 100}`;

/** What each plan gets on our model, from the billing constants. */
const ALLOWANCE = [
  { big: String(FREE_AI_CHECKS_PER_DAY), unit: "a day at most", who: "Free" },
  { big: n(INCLUDED_AI_CHECKS_PER_MONTH.pro), unit: "a month at most", who: "Pro" },
  { big: n(INCLUDED_AI_CHECKS_PER_MONTH.team), unit: "a month at most", who: "Team" },
  { big: "No cap", unit: "$0 from us", who: "Your own AI key" },
] as const;

/** The notes; each moves the yellow frame to its part of the real Billing page. */
const NOTES = AI_CHECKS_ON_SALE ? [
  { title: "Included", text: "Your plan's checks come first. The meter shows what is left and when it resets.", box: { x: 49, y: 102, w: 1950, h: 165 } },
  { title: "Monthly level", text: `On Pro or Team, add more each month: ${Object.entries(AI_CHECK_LEVEL_PRICES).map(([c, p]) => `${n(Number(c))} for ${dollars(p)}`).join(", ")}.`, box: { x: 49, y: 540, w: 952, h: 176 } },
  { title: "Top-ups", text: `One-time packs: ${AI_CHECK_PACKS.map((p) => `${n(p.checks)} for ${dollars(p.priceCents)}`).join(", ")}. Good for 12 months.`, box: { x: 1046, y: 532, w: 952, h: 205 } },
] : [
  { title: "Included", text: "Every plan comes with AI checks. The meter shows how many you have used.", box: { x: 38, y: 218, w: 1972, h: 60 } },
  { title: "When they run out", text: "Checks pause and come back by themselves: at midnight UTC on Free, on the 1st on Pro and Team. There is no bill.", box: { x: 38, y: 300, w: 1972, h: 194 } },
  { title: "Our monthly limit", text: "All AI on our model shares one monthly budget. If it runs out, it pauses until the 1st and none of your checks are used. Your own AI key carries on.", box: { x: 38, y: 36, w: 760, h: 160 } },
];

/** The panel's own texture: short vertical ticks, like a meter's scale. */
const TICKS = {
  backgroundImage: `url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='24' height='40'><g fill='%23eceae3'><rect x='0' y='0' width='1' height='10' opacity='0.09'/><rect x='12' y='0' width='1' height='5' opacity='0.06'/></g></svg>")`,
} as const;

const pct = (v: number, of: number) => `${(v / of) * 100}%`;

/**
 * AI checks. A big dark panel on the paper with a meter-tick texture holds the heading, what each
 * plan includes, and three notes. The real AI checks part of the Billing page hangs out of the
 * panel's bottom edge on a yellow hard shadow; the notes take turns once when the panel comes into
 * view, moving a yellow frame to the part they describe. Hovering or focusing a note picks it.
 */
export function PricingChecks() {
  const calm = useCalm();
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, { once: true, margin: "-160px" });
  const [on, setOn] = useState(0);
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (calm || held || !seen || on >= NOTES.length - 1) return;
    const t = setTimeout(() => setOn((i) => i + 1), 3200);
    return () => clearTimeout(t);
  }, [calm, held, seen, on]);
  const pick = (i: number) => {
    setOn(i);
    setHeld(true);
  };
  const b = NOTES[on].box;

  return (
    <section id="ai-checks" className="scroll-mt-16 px-5 pb-32 pt-10 md:px-10 md:pb-40 md:pt-14" aria-labelledby="checks-title">
      <div className="relative mx-auto flow-root w-full max-w-[1360px] bg-[#090909] px-6 pt-8 text-[#eceae3] md:px-14 md:pt-12">
        <span aria-hidden="true" className="absolute inset-0" style={TICKS} />
        <Corners />
        <div className="relative grid items-end gap-8 lg:grid-cols-[minmax(0,6fr)_minmax(0,6fr)]">
          <h2 id="checks-title" className="font-pixel text-[clamp(2.4rem,4.2vw,4.25rem)] leading-[0.9] tracking-[-0.06em] text-balance">
            {AI_CHECKS_ON_SALE ? "AI checks, paid up front." : "AI checks, included."}
            <span className="block text-[#eceae3]/40">Never billed after.</span>
          </h2>
          <p className="max-w-[44ch] text-lg leading-8 text-[#eceae3]/80 lg:pb-2">
            {AI_CHECKS_ON_SALE ? "AI judges, test grades and explanations run on our model" : "Questions about a run and AI explanations run on our model"}, once an owner or admin turns it on for the project. {AI_CHECKS_ON_SALE ? "" : "AI judges and test grades on our model are paused right now, and extra checks aren't for sale. AI judges and test grades still work with your own AI key. "}Each project gets an allowance from your plan. When they run out, checks pause until {AI_CHECKS_ON_SALE ? "you add more" : "they reset"}. They can also pause sooner: all AI on our model shares ${AI_BUDGET_USD_PER_MONTH} a month, and one account can use up to ${AI_ACCOUNT_USD_PER_MONTH} of it. {AI_CHECKS_ON_SALE ? `Checks you bought don't count toward either, unless a single one could cost more than $${BOUGHT_CHECK_MAX_USD}. ` : ""}{AI_CHECKS_ON_SALE ? "On Free, test sets on costlier models or with very long rows can stop sooner. " : ""}Code checks are always free.
          </p>
        </div>

        <ul className="relative mt-8 grid grid-cols-2 border-t border-[#eceae3]/15 lg:grid-cols-4">
          {ALLOWANCE.map((a, i) => (
            <li key={a.who} className={`py-5 pr-4 ${i ? "lg:border-l lg:border-[#eceae3]/15 lg:pl-6" : ""} ${i % 2 ? "border-l border-[#eceae3]/15 pl-4 lg:pl-6" : ""}`}>
              <p className={`text-[#eceae3]/55 ${LABEL}`}>{a.who}</p>
              <p className="mt-2 font-pixel text-[clamp(1.9rem,3vw,2.75rem)] leading-none tracking-[-0.06em]">{a.big}</p>
              <p className="mt-1 text-[14px] text-[#eceae3]/65">{a.unit}</p>
            </li>
          ))}
        </ul>

        <div ref={ref} className="relative mt-4 grid gap-8 border-t border-[#eceae3]/15 pt-6 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:gap-10">
          <ul className="grid content-start gap-1">
            {NOTES.map((x, i) => (
              <li key={x.title}>
                <button
                  type="button"
                  onClick={() => pick(i)}
                  onMouseEnter={() => pick(i)}
                  onFocus={() => pick(i)}
                  aria-pressed={on === i}
                  className={`w-full border-l-2 py-3 pl-4 text-left transition-[opacity,border-color] duration-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f4d44d] ${on === i ? "border-[#f4d44d]" : "border-[#eceae3]/15 opacity-50 hover:opacity-80"}`}
                >
                  <span className="block text-lg font-medium">{x.title}</span>
                  <span className="mt-1 block text-[15px] leading-6 text-[#eceae3]/70">{x.text}</span>
                </button>
              </li>
            ))}
            <li className="pt-4">
              <Link href="/docs/evaluation" className="inline-flex min-h-11 items-center gap-2 text-[15px] underline decoration-[#eceae3]/40 underline-offset-4 hover:decoration-[#eceae3] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f4d44d]">
                How AI checks work <ArrowRight aria-hidden="true" className="size-4" />
              </Link>
            </li>
          </ul>
          <motion.div
            initial={calm ? false : { opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: "-80px" }}
            transition={{ duration: 0.7, ease: EASE }}
            className="relative -mb-24 self-end shadow-[10px_10px_0_0_#f4d44d] md:-mb-28"
          >
            <Shot src={SHOT.src} w={SHOT.w} h={SHOT.h} crop={CROP} alt={SHOT.alt} />
            <span
              aria-hidden="true"
              className="absolute border-[3px] border-[#f4d44d] transition-all duration-500 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none"
              style={{ left: pct(b.x, CROP.w), top: pct(b.y, CROP.h), width: pct(b.w, CROP.w), height: pct(b.h, CROP.h) }}
            />
          </motion.div>
        </div>
      </div>
    </section>
  );
}
