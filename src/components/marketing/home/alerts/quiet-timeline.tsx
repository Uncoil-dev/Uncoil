"use client";

import { motion } from "framer-motion";
import { AFTER_HEADLINE, EASE, LABEL, SECTION, WRAP } from "../ui";
import { EPISODE } from "./data";
import { AlertsHead } from "./head";

// Slowest answers (p95, seconds) per 10 minutes, 11:00 to 13:30 (example data). The limit is 12 s.
const RATES = [6, 7, 6, 8, 7, 12.4, 13, 14.2, 13.5, 12.6, 9, 7, 6, 6, 7] as const;
const LIMIT = 12;
const TOP = 16;
const FIRED = 5.3; // 11:53, in buckets from 11:00
const RESOLVED = 9.8; // 12:38

/** Take 3: one bad afternoon on a timeline, with only two messages sent: when it started and when it ended. */
export function QuietTimeline() {
  const pct = (bucket: number) => `${(bucket / RATES.length) * 100}%`;
  return (
    <section className={`bg-[#eceae3] text-[#090909] ${SECTION}`} aria-labelledby="alerts-3-title">
      <div className={WRAP}>
        <AlertsHead id="alerts-3-title" title="Two messages, not two hundred.">
          A rule pings once when it is crossed and once when it is back to normal, never every minute in between. Each one opens straight into Uncoil.
        </AlertsHead>
        <figure className={`${AFTER_HEADLINE} border-2 border-[#090909] bg-[#090909] p-5 pt-28 text-[#eceae3] shadow-[8px_8px_0_0_#090909] md:p-8 md:pt-32`}>
          <div className="relative h-56">
            {[
              { at: FIRED, head: `${EPISODE.fired} · Alert`, body: `${EPISODE.rule}. ${EPISODE.what}.`, alert: true },
              { at: RESOLVED, head: `${EPISODE.resolved} · Back to normal`, body: "p95 under 12 s again.", alert: false },
            ].map((p, i) => (
              <motion.div key={p.head} className="absolute bottom-0 z-10 flex flex-col items-start" style={{ left: pct(p.at), top: "-6.5rem" }}
                initial={{ opacity: 0, y: 10 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ delay: 0.9 + i * 0.9, duration: 0.4, ease: EASE }}>
                <div className={`-translate-x-4 w-60 border-2 px-3 py-2 ${p.alert ? "border-[#f4d44d] bg-[#f4d44d] text-black" : "border-[#eceae3] bg-[#090909]"}`}>
                  <p className={LABEL}>{p.head}</p>
                  <p className="mt-1 text-[13px] leading-5">{p.body}</p>
                </div>
                <span aria-hidden="true" className={`w-0.5 flex-1 ${p.alert ? "bg-[#f4d44d]" : "bg-[#eceae3]"}`} />
              </motion.div>
            ))}
            <div className="absolute inset-0 flex items-end gap-1.5">
              {RATES.map((r, i) => (
                <motion.span key={i} aria-hidden="true" className={`flex-1 origin-bottom ${r > LIMIT ? "bg-[#eceae3]" : "bg-[#eceae3]/25"}`} style={{ height: `${(r / TOP) * 100}%` }}
                  initial={{ scaleY: 0 }} whileInView={{ scaleY: 1 }} viewport={{ once: true }} transition={{ delay: i * 0.05, duration: 0.4, ease: EASE }} />
              ))}
            </div>
            <span aria-hidden="true" className="absolute inset-x-0 h-0.5 bg-[#eceae3]/70" style={{ bottom: `${(LIMIT / TOP) * 100}%` }} />
            <span className={`absolute right-0 -translate-y-full pb-1 text-[#eceae3]/70 ${LABEL}`} style={{ bottom: `${(LIMIT / TOP) * 100}%` }}>Limit · 12 s</span>
            <motion.span className={`absolute top-0 -translate-x-1/2 text-center text-[#eceae3]/60 ${LABEL}`} style={{ left: pct((FIRED + RESOLVED) / 2) }}
              initial={{ opacity: 0 }} whileInView={{ opacity: 1 }} viewport={{ once: true }} transition={{ delay: 2.4, duration: 0.4 }}>Still broken · no more pings</motion.span>
          </div>
          <div className={`mt-3 flex justify-between text-[#eceae3]/55 ${LABEL}`}>
            <span>11:00</span><span>11:30</span><span>12:00</span><span>12:30</span><span>13:00</span><span>13:30</span>
          </div>
          <figcaption className={`mt-6 flex justify-between border-t border-[#eceae3]/20 pt-4 text-[#eceae3]/55 ${LABEL}`}>
            <span>Slowest answers (p95) per 10 min · support-agent</span><span>Example data</span>
          </figcaption>
        </figure>
      </div>
    </section>
  );
}
