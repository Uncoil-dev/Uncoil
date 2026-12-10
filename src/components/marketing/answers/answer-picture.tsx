"use client";

import { motion } from "framer-motion";
import { Shot } from "@/components/marketing/home/rounds/shot";
import { EASE, LABEL } from "@/components/marketing/home/ui";
import { useCalm } from "@/components/marketing/home/use-calm";
import type { AnswerScreen } from "./answer-screens";

/** Corner ticks on a dark panel, as on the homepage's night panels. */
function Ticks() {
  const t = "absolute size-3 border-[#eceae3]/45";
  return (
    <span aria-hidden="true">
      <span className={`${t} left-3 top-3 border-l-2 border-t-2`} />
      <span className={`${t} right-3 top-3 border-r-2 border-t-2`} />
      <span className={`${t} bottom-3 left-3 border-b-2 border-l-2`} />
      <span className={`${t} bottom-3 right-3 border-b-2 border-r-2`} />
    </span>
  );
}

/**
 * The real screen that shows an answer, hanging out of the bottom of a small dark panel on a
 * yellow hard shadow. A thin yellow frame closes in once on the part the answer is about, then holds.
 */
export function AnswerPicture({ screen }: { screen: AnswerScreen }) {
  const calm = useCalm();
  const { crop, mark } = screen;
  const pct = (v: number, of: number) => `${(v / of) * 100}%`;
  return (
    <figure className="relative">
      <div className="relative border-2 border-[#090909] bg-[#090909] px-6 pb-24 pt-6 text-[#eceae3] md:px-8 md:pb-40">
        <Ticks />
        <figcaption className={`relative ${LABEL} text-[#eceae3]/70`}>{screen.caption}</figcaption>
      </div>
      <motion.div
        initial={calm ? false : { opacity: 0, y: 24 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, amount: 0.4 }}
        transition={{ duration: 0.8, ease: EASE }}
        className="relative -mt-16 ml-5 mr-[-0.5rem] border-2 border-[#090909] shadow-[10px_10px_0_0_#f4d44d] md:-mt-32 md:ml-10 md:mr-[-1.5rem]"
      >
        <Shot src={screen.src} w={screen.w} h={screen.h} crop={crop} alt={screen.alt} />
        {mark && (
          <motion.span
            aria-hidden="true"
            initial={calm ? false : { opacity: 0, scale: 1.25 }}
            whileInView={{ opacity: 1, scale: 1 }}
            viewport={{ once: true, amount: 0.6 }}
            transition={{ duration: 0.7, delay: 0.5, ease: EASE }}
            className="absolute border-[3px] border-[#f4d44d]"
            style={{ left: pct(mark.x - crop.x, crop.w), top: pct(mark.y - crop.y, crop.h), width: pct(mark.w, crop.w), height: pct(mark.h, crop.h) }}
          />
        )}
      </motion.div>
    </figure>
  );
}
