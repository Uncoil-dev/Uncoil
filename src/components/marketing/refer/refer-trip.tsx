"use client";

import { useEffect, useRef, useState } from "react";
import { useInView } from "framer-motion";
import { normalizeReferral } from "@/lib/referral";
import { DarkField } from "@/components/marketing/home/rounds/dark-field";
import { LABEL } from "@/components/marketing/home/ui";
import { useCalm } from "@/components/marketing/home/use-calm";
import { referralSteps } from "@/components/marketing/referral-link-builder";

/**
 * The trip a shared link takes, as one dark diagram: four hops joined by arrows. When it scrolls
 * into view the hops light up in turn, once, and stay lit; the last one, the line we store, is the
 * one yellow box. Each hop shows the code typed at the top of the page.
 */
export function ReferTrip({ handle }: { handle: string }) {
  const steps = referralSteps(normalizeReferral(handle));
  const calm = useCalm();
  const ref = useRef<HTMLOListElement>(null);
  const seen = useInView(ref, { once: true, amount: 0.25 });
  const [lit, setLit] = useState(0);
  const shown = calm ? steps.length : lit;

  useEffect(() => {
    if (calm || !seen) return;
    const t = setInterval(() => setLit((n) => (n >= steps.length ? n : n + 1)), 450);
    return () => clearInterval(t);
  }, [calm, seen, steps.length]);

  return (
    <section className="relative bg-[#090909] px-5 py-16 text-[#eceae3] md:px-10 md:py-24" aria-labelledby="refer-trip">
      <DarkField />
      <div className="relative mx-auto w-full max-w-[1280px]">
        <div className="grid gap-8 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-end">
          <h2 id="refer-trip" className="font-pixel text-[clamp(2.4rem,4.2vw,4.25rem)] leading-[0.9] tracking-[-0.07em] text-balance">
            Four hops, one code.
            <span className="mt-1 block text-[#eceae3]/40">Type above, watch it travel.</span>
          </h2>
          <p className="max-w-[40ch] text-lg leading-8 text-[#eceae3]/80 lg:pb-2">
            Your code rides along from the link to the sign-up. Nothing is paid out: it only tells us who brought someone in.
          </p>
        </div>

        <ol ref={ref} className="mt-12 grid gap-4 md:mt-16 md:grid-cols-4 md:gap-10">
          {steps.map((s, i) => {
            const on = i < shown;
            const last = i === steps.length - 1;
            return (
              <li key={s.who} className="relative">
                <div
                  className={`flex h-full flex-col border-2 p-5 transition-[background-color,border-color,color] duration-500 md:min-h-56 md:p-6 ${
                    on ? (last ? "border-[#f4d44d] bg-[#f4d44d] text-[#090909]" : "border-[#eceae3] text-[#eceae3]") : "border-[#eceae3]/20 text-[#eceae3]/35"
                  }`}
                >
                  <span className={`${LABEL} ${on ? "opacity-70" : ""}`}>{s.who}</span>
                  <span className="mb-6 mt-4 block font-pixel text-[clamp(1.6rem,2.2vw,2rem)] leading-[0.95] tracking-[-0.05em]">{s.title}</span>
                  <span className={`mt-auto block [overflow-wrap:anywhere] border-t-2 pt-4 font-mono text-[12px] leading-5 ${on ? "border-current/30" : "border-current/20"}`}>
                    {s.detail}
                  </span>
                </div>
                {!last && (
                  <svg aria-hidden="true" viewBox="0 0 40 12" className="absolute -right-10 top-1/2 hidden w-10 -translate-y-1/2 md:block">
                    <path
                      d="M2 6 H34 M28 1 L35 6 L28 11"
                      fill="none"
                      stroke={i + 1 < shown ? "#eceae3" : "rgba(236,234,227,0.2)"}
                      strokeWidth="1.5"
                      style={{ transition: "stroke 0.5s" }}
                    />
                  </svg>
                )}
              </li>
            );
          })}
        </ol>
        <p className="mt-8 max-w-2xl text-sm leading-6 text-[#eceae3]/60">
          The yellow line is what we store next to a newsletter sign-up. Without a code, it is the sign-up source alone.
        </p>
      </div>
    </section>
  );
}
