"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { UncoilMark } from "@/components/brand/uncoil-mark";
import { primary, H2 } from "../ui";
import { useCalm } from "../use-calm";
import { GROUPS } from "./stack-data";
import { HEAD, LINE, Sprite, type ArtName } from "./stack-art";

// Take 2 · Switchboard. Every kind of tool is a socket on the left, wired at right angles into one
// Uncoil block, which feeds the real trace on the right and sends alerts out below it. The sockets
// take turns lighting their wire yellow; pointing at or tabbing into one holds it.

const INPUTS = GROUPS.filter((g) => g.id !== "alerts");
const ALERTS = GROUPS.find((g) => g.id === "alerts")!;
const ICON: Record<string, ArtName> = { languages: "code", gateways: "route", frameworks: "graph", providers: "model", coding: "terminal" };
const SHORT: Record<string, string> = { gateways: "Gateways", frameworks: "Agent frameworks", providers: "Model providers" };

/** Where each socket's wire bends down or up to the trunk, in percent of the wire column. */
const BEND = [22, 46, 0, 46, 22];
const WIRE = { vectorEffect: "non-scaling-stroke" } as const;

export function StackV2() {
  const calm = useCalm();
  const [on, setOn] = useState(0);
  const [held, setHeld] = useState(false);

  useEffect(() => {
    if (held || calm) return;
    const t = setInterval(() => setOn((i) => (i + 1) % INPUTS.length), 2800);
    return () => clearInterval(t);
  }, [held, calm]);

  const n = INPUTS.length;
  const y = (i: number) => ((i + 0.5) / n) * 100;
  const path = (i: number) => (i === 2 ? `M0 ${y(i)} H100` : `M0 ${y(i)} H${BEND[i]} V50 H100`);

  return (
    <section id="works-with" className="bg-[#090909] px-5 pb-20 pt-24 text-[#eceae3] md:px-10 md:pb-28 md:pt-32" aria-labelledby="stack-v2-title">
      <div className="mx-auto w-full max-w-[1280px]">
        <div className="grid items-end gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-8">
          <h2 id="stack-v2-title" className={H2}>{HEAD}</h2>
          <p className="max-w-[44ch] text-lg leading-8 text-[#eceae3]/80 lg:pb-2">{LINE}</p>
        </div>

        <div className="mt-14 grid gap-y-8 md:mt-20 lg:grid-cols-[minmax(0,5fr)_minmax(4rem,1.1fr)_7.5rem_2.5rem_minmax(0,5.6fr)]">
          <ul className="grid" onMouseLeave={() => setHeld(false)}>
            {INPUTS.map((g, i) => {
              const lit = on === i;
              return (
                <li
                  key={g.id}
                  onMouseEnter={() => { setOn(i); setHeld(true); }}
                  onFocus={() => { setOn(i); setHeld(true); }}
                  className={`relative flex min-h-[6.5rem] items-center gap-4 border-t-2 py-4 pr-6 transition-[opacity,border-color] duration-300 motion-reduce:transition-none ${lit ? "border-[#f4d44d]" : "border-[#eceae3]/15 opacity-55"}`}
                >
                  <Sprite name={ICON[g.id]} tone="night" className="size-8" />
                  <div className="min-w-0">
                    <h3 className="text-lg font-medium">{SHORT[g.id] ?? g.title}</h3>
                    <p className="mt-1 text-[14px] leading-6 text-[#eceae3]/70">
                      {g.tools.map((t, k) => (
                        <span key={t.name}>
                          <Link href={t.href} className="hover:text-[#eceae3] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f4d44d]">{t.name}</Link>
                          {k < g.tools.length - 1 ? ", " : ""}
                        </span>
                      ))}
                    </p>
                  </div>
                  {/* The jack the wire leaves from. */}
                  <span aria-hidden="true" className={`absolute right-0 top-1/2 hidden h-5 w-3 -translate-y-1/2 lg:block ${lit ? "bg-[#f4d44d]" : "bg-[#eceae3]/50"}`} />
                </li>
              );
            })}
          </ul>

          <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none" className="hidden h-full w-full lg:block" shapeRendering="crispEdges">
            {INPUTS.map((g, i) => (on === i ? null : <path key={g.id} d={path(i)} fill="none" stroke="rgba(236,234,227,0.28)" strokeWidth="4" style={WIRE} />))}
            <path d={path(on)} fill="none" stroke="#f4d44d" strokeWidth="6" style={WIRE} />
          </svg>

          <div className="relative grid min-h-24 place-items-center bg-[#eceae3] px-4 py-6 text-[#090909] shadow-[6px_6px_0_0_#f4d44d] lg:min-h-0 lg:self-center lg:py-12">
            <div className="grid justify-items-center gap-3 text-center">
              <UncoilMark className="h-auto w-12" />
              <span className="font-pixel text-2xl leading-none tracking-[-0.05em]">uncoil</span>
              <span className="font-mono text-[11px] text-black/60">init()</span>
            </div>
          </div>

          <span aria-hidden="true" className="hidden h-1.5 self-center bg-[#f4d44d] lg:block" />

          <div className="grid content-center gap-8">
            <figure className="shadow-[10px_10px_0_0_#eceae3]">
              <Image
                src="/images/product-screens/trace-tree-2.webp"
                alt="The run as Uncoil shows it: an order-status agent run with its model calls, tool calls and the step that failed."
                width={1263}
                height={691}
                sizes="(min-width: 1024px) 520px, 100vw"
                className="block h-auto w-full"
              />
            </figure>
            <div className="flex items-start gap-4 border-t-2 border-[#eceae3]/15 pt-4">
              <Sprite name="bell" tone="night" className="size-8" />
              <div>
                <h3 className="text-lg font-medium">{ALERTS.title}</h3>
                <p className="mt-1 text-[14px] leading-6 text-[#eceae3]/70">{ALERTS.tools.map((t) => t.name).join(", ")}</p>
              </div>
            </div>
          </div>
        </div>

        <div className="mt-14 flex flex-wrap items-center gap-x-8 gap-y-4 md:mt-20">
          <Link href="/integrations" className={primary("ink")}>
            See all integrations <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
          <p className="text-[15px] text-[#eceae3]/70">
            Missing yours?{" "}
            <Link href="/contact" className="text-[#eceae3] underline decoration-[#eceae3]/40 underline-offset-4 hover:decoration-[#eceae3] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f4d44d]">Ask for it</Link>
          </p>
        </div>
      </div>
    </section>
  );
}
