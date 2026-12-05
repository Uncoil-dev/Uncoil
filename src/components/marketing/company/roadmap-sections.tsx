"use client";

import Link from "next/link";
import { useRef } from "react";
import { LayoutGroup, motion, useInView, useReducedMotion } from "framer-motion";
import { IDEAS_BOARD_URL } from "@/lib/community";
import { AFTER_EYEBROW, AFTER_HEADLINE, BODY, EASE, H2, LABEL, SECTION, WRAP } from "@/components/marketing/home/ui";
import { roadmapRules, roadmapStages, type RoadmapStage } from "./roadmap-data";

function Eyebrow({ children, ink = false }: { children: string; ink?: boolean }) {
  return (
    <p className={`flex items-center gap-3 ${LABEL}`}>
      <span className={`size-2 ${ink ? "bg-[#090909]" : "bg-[#f4d44d]"}`} aria-hidden="true" />
      {children}
    </p>
  );
}

/** One column of the board. The box turns cream when pointed at; the in-progress one carries the yellow. */
function StageBox({ stage, hot, wide }: { stage: RoadmapStage; hot: boolean; wide: boolean }) {
  return (
    <article className="group flex flex-col border-2 border-[#eceae3] bg-[#090909] text-[#eceae3] shadow-[6px_6px_0_0_#eceae3] transition-colors duration-200 hover:bg-[#eceae3] hover:text-[#090909]">
      <header className={`flex items-end justify-between gap-4 border-b-2 border-current px-5 py-4 ${hot ? "bg-[#f4d44d] text-[#090909]" : ""}`}>
        <span className="font-pixel text-[clamp(2.4rem,4vw,3.5rem)] leading-[0.85] tracking-[-0.06em]">{stage.code}</span>
        <span className="text-right">
          <span className="block font-pixel text-4xl leading-none tracking-[-0.06em]">{stage.items.length}</span>
          <span className={`block ${LABEL}`}>{stage.status}</span>
        </span>
      </header>
      <div className="flex-1 px-5 pb-6 pt-5">
        <h3 className="font-pixel text-[1.6rem] leading-[0.95] tracking-[-0.05em] text-balance">{stage.title}</h3>
        <ul className={`mt-5 grid gap-x-6 ${wide ? "sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2" : ""}`}>
          {stage.items.map((item) => (
            <li key={item} className="flex gap-3 border-t border-current/25 py-2 text-sm leading-5">
              <span className="mt-1.5 size-1.5 shrink-0 bg-current" aria-hidden="true" />
              {item}
            </li>
          ))}
        </ul>
      </div>
    </article>
  );
}

/** Where does each piece of work stand today? Every item on the roadmap, in its stage. */
export function RoadmapBoard() {
  return (
    <section className={`bg-[#090909] text-[#eceae3] ${SECTION}`} aria-labelledby="roadmap-board">
      <div className={WRAP}>
        <Eyebrow>Where things stand</Eyebrow>
        <h2 id="roadmap-board" className={`max-w-4xl ${AFTER_EYEBROW} ${H2}`}>Now, next, later.</h2>
        <p className={`mt-6 max-w-xl text-white/75 ${BODY}`}>Everything on the list, in the stage it is in today. The yellow column is what the team is building right now.</p>
        <div className={`grid gap-8 lg:grid-cols-[1.5fr_1fr_1fr] lg:items-start ${AFTER_HEADLINE}`}>
          {roadmapStages.map((s, i) => (
            <StageBox key={s.code} stage={s} hot={i === 1} wide={i === 0} />
          ))}
        </div>
      </div>
    </section>
  );
}

const queue = roadmapStages[2].items;
const FAILURE = "A failure seen in production";

/** How does something move up? A real failure jumps to the front of the planned queue. */
function QueueDiagram() {
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, { once: true, amount: 0.5 });
  const reduce = useReducedMotion();
  const jumped = reduce ? true : seen;
  const rows = jumped ? [FAILURE, ...queue] : [...queue, FAILURE];
  return (
    <div ref={ref} className="border-2 border-[#090909] bg-[#eceae3] p-5 shadow-[6px_6px_0_0_#090909] md:p-7">
      <p className={LABEL}>Planned queue, top is built first</p>
      <LayoutGroup>
        <ol className="mt-4 grid gap-2">
          {rows.map((r, i) => {
            const hot = r === FAILURE;
            return (
              <motion.li
                key={r}
                layout={!reduce}
                transition={{ duration: 0.8, ease: EASE, delay: hot ? 0.2 : 0 }}
                className={`flex items-center gap-4 border-2 border-[#090909] px-4 py-3 text-sm leading-5 ${hot ? "bg-[#f4d44d] font-medium" : "bg-[#eceae3]"}`}
              >
                <span className="w-5 font-mono text-[11px]" aria-hidden="true">{i + 1}</span>
                {r}
              </motion.li>
            );
          })}
        </ol>
      </LayoutGroup>
      <p className="mt-4 text-[13px] leading-5 text-[#090909]/70">Illustration of the first rule: the item that would have caught a real failure moves to the front.</p>
    </div>
  );
}

/** How does something move up the list? The three rules, beside the queue they act on. */
export function RoadmapRules() {
  return (
    <section className={`bg-[#eceae3] text-[#090909] ${SECTION} md:pb-24`} aria-labelledby="roadmap-rules">
      <div className={WRAP}>
        <Eyebrow ink>How we decide</Eyebrow>
        <h2 id="roadmap-rules" className={`max-w-4xl ${AFTER_EYEBROW} ${H2}`}>Three rules for what moves up.</h2>
        <div className={`grid gap-10 lg:grid-cols-[1fr_1fr] lg:gap-16 ${AFTER_HEADLINE}`}>
          <ol className="grid content-start gap-0 border-y-2 border-[#090909]">
            {roadmapRules.map(([t, body], i) => (
              <li key={t} className="grid grid-cols-[auto_1fr] gap-x-5 border-b-2 border-[#090909] py-6 last:border-b-0">
                <span className="font-pixel text-4xl leading-none tracking-[-0.06em]">0{i + 1}</span>
                <div>
                  <h3 className="font-pixel text-[clamp(1.7rem,2.6vw,2.25rem)] leading-[0.95] tracking-[-0.05em]">{t}</h3>
                  <p className="mt-3 text-[15px] leading-6 text-[#090909]/75">{body}</p>
                </div>
              </li>
            ))}
          </ol>
          <QueueDiagram />
        </div>
      </div>
    </section>
  );
}

/** Where do requests go? The ideas board, with the three steps from post to the list. */
export function RoadmapRequests() {
  const steps = [["Post", "Say what is blocking your agents."], ["Vote", "Back an idea that matches yours."], ["Moves up", "The roadmap follows real agent teams."]] as const;
  return (
    <section className={`bg-[#090909] text-[#eceae3] ${SECTION} md:pb-20`} aria-labelledby="roadmap-requests">
      <div className={WRAP}>
        <div className="grid gap-12 lg:grid-cols-[1fr_1fr] lg:items-center lg:gap-16">
          <div>
            <Eyebrow>Requests</Eyebrow>
            <h2 id="roadmap-requests" className={`${AFTER_EYEBROW} ${H2}`}>From your post to the list.</h2>
            <p className={`mt-6 max-w-md text-white/75 ${BODY}`}>
              Missing something you need? Post what is blocking your team on the{" "}
              <a href={IDEAS_BOARD_URL} className="underline underline-offset-4 decoration-[#f4d44d] decoration-2 hover:bg-[#f4d44d] hover:text-[#090909]">ideas board</a>
              , or vote on an idea that matches. Shipped work is in the{" "}
              <Link href="/changelog" className="underline underline-offset-4 decoration-[#f4d44d] decoration-2 hover:bg-[#f4d44d] hover:text-[#090909]">changelog</Link>.
            </p>
          </div>
          <ol className="grid gap-0">
            {steps.map(([t, body], i) => (
              <li key={t} className="group flex items-center gap-5 border-2 border-[#eceae3] bg-[#090909] px-5 py-5 text-[#eceae3] transition-colors duration-200 hover:bg-[#eceae3] hover:text-[#090909] [&:not(:first-child)]:-mt-0.5">
                <span className={`grid size-12 shrink-0 place-items-center font-pixel text-2xl leading-none ${i === 2 ? "bg-[#f4d44d] text-[#090909]" : "border-2 border-current"}`}>{i + 1}</span>
                <span>
                  <span className="block font-pixel text-3xl leading-none tracking-[-0.05em]">{t}</span>
                  <span className="mt-1 block text-[15px] leading-6 opacity-75">{body}</span>
                </span>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}
