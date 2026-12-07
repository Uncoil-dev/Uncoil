"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useCalm } from "../use-calm";
import { AFTER_HEADLINE, EASE, LABEL, SECTION, WRAP } from "../ui";
import { EPISODE, RUN } from "./data";
import { AlertsHead } from "./head";

const RUN_LINE = `${RUN.agent} · ${RUN.step} · ${RUN.error}: ${RUN.detail}`;

// What each channel receives, written from the message formats Uncoil sends.
const CHANNELS = [
  { name: "Slack", where: "# support-ops", lines: ["Uncoil alert: RUN FAILED", RUN_LINE], button: "View trace" },
  { name: "Teams", where: "Support channel", lines: ["Uncoil alert: RUN FAILED", RUN_LINE], button: "View trace" },
  { name: "Discord", where: "# agent-alerts", lines: ["Alert: run failed", `Project  support-agent    Failing step  ${RUN.step}`], button: "Opens the run" },
  { name: "Email", where: "on-call@", lines: [`Subject: Uncoil alert: ${EPISODE.rule}`, `${EPISODE.what}.`], button: "Open in Uncoil" },
  {
    name: "Webhook", where: "POST to your URL", button: null,
    lines: [`{ "event": "alert.fired",`, `  "rule": { "name": "${EPISODE.rule}", "metric": "slow_p95_seconds", "threshold": 12 },`, `  "value": 14.2,`, `  "dashboardUrl": "https://www.uncoil.dev/dashboard/…" }`],
  },
] as const;

/** Take 4: one alert, five places it can land. Tabs switch between what each channel actually receives. */
export function Channels() {
  const calm = useCalm();
  const [at, setAt] = useState(0);
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (calm || held) return;
    const id = setInterval(() => setAt((n) => (n + 1) % CHANNELS.length), 2800);
    return () => clearInterval(id);
  }, [calm, held]);
  const c = CHANNELS[at];

  return (
    <section className={`bg-[#eceae3] text-[#090909] ${SECTION}`} aria-labelledby="alerts-4-title">
      <div className={WRAP}>
        <AlertsHead id="alerts-4-title" title="It lands where your team already looks.">
          Slack, Teams, Discord, email or your own webhook. Every message carries a link back to the run or rule behind it.
        </AlertsHead>
        <div className={`${AFTER_HEADLINE} grid gap-8 lg:grid-cols-[16rem_1fr]`} onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)}>
          <div role="tablist" aria-label="Where alerts go" className="flex flex-wrap gap-2 lg:flex-col">
            {CHANNELS.map((ch, i) => (
              <button key={ch.name} type="button" role="tab" aria-selected={i === at} onClick={() => setAt(i)}
                className={`flex min-h-12 items-center justify-between border-2 border-[#090909] px-4 text-left transition-colors duration-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${i === at ? "bg-[#f4d44d] shadow-[4px_4px_0_0_#090909]" : "bg-transparent hover:bg-black/5"}`}>
                <span className="font-pixel text-2xl tracking-[-0.05em]">{ch.name}</span>
                <span className={`hidden text-black/55 lg:inline ${LABEL}`}>{ch.where}</span>
              </button>
            ))}
          </div>
          <figure role="tabpanel" aria-label={`What arrives in ${c.name}`} className="flex min-h-80 flex-col border-2 border-[#090909] bg-[#090909] text-[#eceae3] shadow-[8px_8px_0_0_#090909]">
            <p className={`flex justify-between border-b border-[#eceae3]/20 px-5 py-3 text-[#eceae3]/60 ${LABEL}`}><span>{c.name} · {c.where}</span><span>Example data</span></p>
            <AnimatePresence mode="wait">
              <motion.div key={c.name} className="flex-1 p-6 md:p-8" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.3, ease: EASE }}>
                {c.lines.map((l, i) => (
                  <p key={l} className={i === 0 && c.button ? "text-lg font-semibold" : "mt-2 whitespace-pre-wrap font-mono text-[14px] leading-6 text-[#eceae3]/80"}>{l}</p>
                ))}
                {c.button && <span className={`mt-6 inline-flex min-h-10 items-center border-2 border-[#eceae3] px-4 ${LABEL}`}>{c.button} →</span>}
              </motion.div>
            </AnimatePresence>
          </figure>
        </div>
      </div>
    </section>
  );
}
