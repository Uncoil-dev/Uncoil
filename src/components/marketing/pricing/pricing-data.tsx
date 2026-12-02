"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowRight } from "lucide-react";
import { BACKUP_DAYS, TRACE_STORE_LOCATION } from "@/lib/data-locations";
import { CREAM, INK, YELLOW } from "@/components/marketing/home/pixels";
import { useCalm } from "@/components/marketing/home/use-calm";
import { useGridCanvas } from "@/components/marketing/home/use-grid";
import { BODY, H2, LABEL } from "@/components/marketing/home/ui";

const WRAP = "mx-auto w-full max-w-[1360px] px-5 md:px-10";

/** The four places a span passes through, matching the security page. The US hop is named on purpose. */
export const HOPS = [
  { title: "Your agent", where: "Your servers", body: "Spans leave with your project key. We only ever store a hash of that key." },
  { title: "Redaction", where: "EU", body: "Emails, phone numbers, card numbers and API keys are scrubbed out before anything leaves the EU." },
  { title: "Queue", where: "United States", body: "The queue that hands spans on runs in the US, so we don't claim everything stays in the EU." },
  { title: "Storage", where: TRACE_STORE_LOCATION ?? "Our own server", body: `Traces sit on a server we run ourselves. Accounts are in Ireland, and backups stay in the EU for ${BACKUP_DAYS} days.` },
] as const;

const STOPS = HOPS.map((_, i) => (i * 2 + 1) / (HOPS.length * 2));
const SPEED = 0.3; // share of the width per second
const WAIT = 1.6;

/** One span as a yellow block sliding along a wire past four posts. It is speckled until the redaction post cleans it. */
function SpanWire({ onStop }: { onStop: (i: number) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const calm = useCalm();
  const report = useRef(onStop);
  const last = useRef(-2);
  useEffect(() => {
    report.current = onStop;
  });

  const legs = [...STOPS, 1.05];
  const times: { start: number; arrive: number; leave: number }[] = [];
  let clock = 0;
  let from = -0.05;
  for (let i = 0; i < legs.length; i++) {
    const arrive = clock + (legs[i] - from) / SPEED;
    const leave = arrive + (i < STOPS.length ? WAIT : 0.6);
    times.push({ start: clock, arrive, leave });
    clock = leave;
    from = legs[i];
  }

  useGridCanvas(
    ref,
    ({ px, seconds }) => {
      const t = calm ? times[STOPS.length - 1].arrive : seconds % clock;
      let share = -0.05;
      let reached = -1;
      let prev = -0.05;
      for (let i = 0; i < legs.length; i++) {
        const { start, arrive, leave } = times[i];
        if (t < start) break;
        if (t < arrive) {
          share = prev + (legs[i] - prev) * ((t - start) / (arrive - start));
          break;
        }
        share = legs[i];
        if (i < STOPS.length) reached = i;
        if (t < leave) break;
        prev = legs[i];
      }
      if (reached !== last.current) {
        last.current = reached;
        report.current(reached);
      }
      const mid = Math.floor(px.h / 2);
      px.clear(INK);
      px.rect(0, mid, px.w, 1, CREAM);
      STOPS.forEach((s, i) => {
        const cx = Math.round(s * px.w);
        const lit = i === reached;
        px.rect(cx - 6, mid - 5, 13, 11, lit ? CREAM : INK);
        px.rect(cx - 6, mid - 5, 13, 1, CREAM);
        px.rect(cx - 6, mid + 5, 13, 1, CREAM);
        px.rect(cx - 6, mid - 5, 1, 11, CREAM);
        px.rect(cx + 6, mid - 5, 1, 11, CREAM);
      });
      const x = Math.round(share * px.w);
      const clean = share >= STOPS[1];
      px.rect(x - 3, mid - 2, 7, 5, YELLOW);
      if (!clean) for (const [dx, dy] of [[-2, -1], [1, 0], [-1, 1], [2, 2]] as const) px.set(x + dx, mid + dy, INK);
      px.swap();
    },
    { still: calm },
  );

  return (
    <div className="h-[72px] md:h-[96px]" aria-hidden="true">
      <canvas ref={ref} className="block [image-rendering:pixelated]" />
    </div>
  );
}

/** The pricing page's data section: where a span goes on its way to storage, US hop included. */
export function PricingData() {
  const [at, setAt] = useState(HOPS.length - 1);
  return (
    <section className="bg-[#eceae3] py-16 text-[#090909] md:py-24" aria-labelledby="data-path">
      <div className={WRAP}>
        <div className="flex flex-wrap items-end justify-between gap-8">
          <div className="max-w-3xl">
            <p className={`flex items-center gap-3 ${LABEL}`}>
              <span className="size-2 bg-[#090909]" aria-hidden="true" />
              Where your data lives
            </p>
            <h2 id="data-path" className={`mt-6 ${H2}`}>Follow one span to where it&apos;s kept.</h2>
          </div>
          <p className={`max-w-sm opacity-75 ${BODY}`}>Four stops. One of them is in the US, so it&apos;s on the map too.</p>
        </div>
        <div className="mt-10"><SpanWire onStop={(i) => i >= 0 && setAt(i)} /></div>
        <ol className="grid gap-y-6 sm:grid-cols-4">
          {HOPS.map((h, i) => (
            <li key={h.title} className={`px-4 py-5 transition-colors duration-300 ${i === at ? "bg-[#090909] text-[#eceae3]" : ""}`}>
              <p className={`opacity-60 ${LABEL}`}>{h.where}</p>
              <p className="mt-2 font-pixel text-[1.75rem] leading-none tracking-[-0.05em]">{h.title}</p>
              <p className="mt-3 text-[14px] leading-6 opacity-80">{h.body}</p>
            </li>
          ))}
        </ol>
        <Link href="/security#data" className={`group mt-8 inline-flex min-h-11 items-center gap-2 border-b-2 border-current ${LABEL}`}>
          Every place your data sits <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-1" aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}
