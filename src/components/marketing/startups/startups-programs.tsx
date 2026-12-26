"use client";

import { motion } from "framer-motion";
import { spritePaths } from "@/components/marketing/home/kit";
import { EASE, LABEL } from "@/components/marketing/home/ui";
import { useCalm } from "@/components/marketing/home/use-calm";
import { PROGRAMS, type Program } from "./startups-data";

/** A program's own 12x12 pixel icon: the text colour with yellow details. */
function Icon({ rows }: { rows: Program["icon"] }) {
  const { cream, yellow } = spritePaths(rows);
  return (
    <svg viewBox="0 0 12 12" width={48} height={48} shapeRendering="crispEdges" className="shrink-0" aria-hidden="true">
      <path d={cream} fill="currentColor" />
      <path d={yellow} fill="#f4d44d" />
    </svg>
  );
}

/**
 * Which program fits? Three tiles side by side on the paper, each with its own pixel icon and
 * name, the deal, who qualifies, what to send and the price you pay. They rise in once as the
 * section comes into view, then hold; pointing at one turns it to ink.
 */
export function StartupsPrograms() {
  const calm = useCalm();
  return (
    <section className="px-5 py-14 md:px-10 md:py-20" aria-labelledby="st-programs">
      <div className="mx-auto w-full max-w-[1280px]">
        <div className="grid gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-end">
          <h2 id="st-programs" className="font-pixel text-[clamp(2.4rem,4.2vw,4.25rem)] leading-[0.9] tracking-[-0.07em] text-balance">Three programs. Pick the one that fits.</h2>
          <p className="max-w-[40ch] text-[16px] leading-7 text-black/70 lg:pb-2 md:text-lg md:leading-8">Each one starts with one email, and a person reads it. Free stays free for everyone else.</p>
        </div>
        <ul className="mt-10 grid gap-6 md:mt-12 lg:grid-cols-3">
          {PROGRAMS.map((p, i) => (
            <motion.li
              key={p.id}
              initial={calm ? false : { opacity: 0, y: 32 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.3 }}
              transition={{ duration: 0.7, delay: i * 0.12, ease: EASE }}
              className="group flex flex-col border-2 border-[#090909] bg-[#eceae3] shadow-[6px_6px_0_0_#090909] transition-colors duration-300 hover:bg-[#090909] hover:text-[#eceae3]"
            >
              <div className="flex items-center gap-4 border-b-2 border-current px-5 py-4">
                <Icon rows={p.icon} />
                <h3 className={`text-[12px] ${LABEL}`}>{p.name}</h3>
              </div>
              <div className="flex flex-1 flex-col px-5 pb-6 pt-5">
                <p className="font-pixel text-[clamp(1.8rem,2.4vw,2.3rem)] leading-[0.95] tracking-[-0.05em]">{p.deal}</p>
                <dl className="mb-6 mt-5 space-y-4 text-[15px] leading-6">
                  <div>
                    <dt className={`opacity-55 ${LABEL}`}>Who</dt>
                    <dd className="mt-1">{p.who}</dd>
                  </div>
                  {p.small && (
                    <div>
                      <dt className={`opacity-55 ${LABEL}`}>Smaller project</dt>
                      <dd className="mt-1">{p.small}</dd>
                    </div>
                  )}
                  <div>
                    <dt className={`opacity-55 ${LABEL}`}>Send</dt>
                    <dd className="mt-1">{p.how}</dd>
                  </div>
                </dl>
                <ul className="mt-auto space-y-2 border-t-2 border-current pt-4" aria-label={`You pay, ${p.note.toLowerCase()}`}>
                  {p.rows.map((r) => (
                    <li key={r.plan} className="flex items-baseline justify-between gap-4 pt-2">
                      <span className={LABEL}>{r.plan}</span>
                      <span className="flex items-baseline gap-3">
                        <span className="font-mono text-[13px] opacity-50">list {r.list}</span>
                        <span className="font-pixel text-[1.75rem] leading-none tracking-[-0.05em]">{r.pay}</span>
                      </span>
                    </li>
                  ))}
                  <li className={`pt-1 opacity-55 ${LABEL}`}>{p.note}</li>
                </ul>
              </div>
            </motion.li>
          ))}
        </ul>
      </div>
    </section>
  );
}
