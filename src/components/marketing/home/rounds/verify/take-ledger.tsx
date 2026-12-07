"use client";

import { motion } from "framer-motion";
import { Eyebrow } from "../../eyebrow";
import { AFTER_EYEBROW, AFTER_HEADLINE, BODY, EASE, H2, LABEL, SECTION, WRAP } from "../../ui";
import { RELEASE, SHOTS, WEEK } from "./data";
import { Shot } from "./shot";

const ROWS = [...WEEK, { label: "lookup_order errors", before: "83", after: "Resolved", note: "error group, started in v1.4.0" }];

/** Take 5: a before and after ledger for the release that carried the fix, beside the real Comparisons page. */
export function VerifyLedger() {
  return (
    <section className={`bg-[#eceae3] text-[#090909] ${SECTION}`} aria-labelledby="verify-ledger-title">
      <div className={WRAP}>
        <Eyebrow n="5" on="cream">Verify the fix</Eyebrow>
        <div className={`${AFTER_EYEBROW} grid gap-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:items-end lg:gap-14`}>
          <h2 id="verify-ledger-title" className={H2}>Every fix gets a before and after.</h2>
          <p className={`max-w-xl text-black/75 ${BODY}`}>Paste the cause into your coding agent and ship. A week later the release has its own line: failures, cost per run and speed, before and after.</p>
        </div>
        <div className={`${AFTER_HEADLINE} grid gap-10 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)] lg:items-start lg:gap-14`}>
          <table className="w-full border-2 border-[#090909] bg-[#eceae3] shadow-[10px_10px_0_0_#090909]">
            <caption className={`border-2 border-b-0 border-[#090909] bg-[#090909] px-4 py-3 text-left text-[#eceae3] ${LABEL}`}>Release {RELEASE.after} · fixes lookup_order</caption>
            <thead>
              <tr className={`border-b-2 border-[#090909] text-left ${LABEL}`}>
                <th scope="col" className="px-4 py-3 font-normal text-black/60">Measure</th>
                <th scope="col" className="px-4 py-3 font-normal text-black/60">{RELEASE.before} week</th>
                <th scope="col" className="bg-[#f4d44d] px-4 py-3 font-normal">{RELEASE.after} week</th>
              </tr>
            </thead>
            <tbody>
              {ROWS.map((r, i) => (
                <motion.tr key={r.label} className="border-b border-[#090909]/25 last:border-b-0" initial={{ opacity: 0, x: -12 }} whileInView={{ opacity: 1, x: 0 }} viewport={{ once: true, margin: "-60px" }} transition={{ duration: 0.4, ease: EASE, delay: 0.15 + i * 0.12 }}>
                  <th scope="row" className="px-4 py-4 text-left font-normal">
                    <span className="block text-[15px]">{r.label}</span>
                    <span className="block font-mono text-[11px] text-black/55">{r.note}</span>
                  </th>
                  <td className="px-4 py-4 font-mono text-[15px] tabular-nums text-black/55">{r.before}</td>
                  <td className="px-4 py-4 font-mono text-lg tabular-nums">{r.after}</td>
                </motion.tr>
              ))}
            </tbody>
          </table>
          <div className="min-w-0">
            <Shot {...SHOTS.compare} title="Comparisons · week after vs before" />
            <p className={`mt-4 text-black/55 ${LABEL}`}>Where the numbers come from · example data</p>
          </div>
        </div>
      </div>
    </section>
  );
}
