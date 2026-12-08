"use client";

import { Fragment, useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { motion } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { H2, primary } from "../ui";
import { useCalm } from "../use-calm";
import { EASE } from "./broke-simple";
import { GROUPS, type Tool } from "./stack-data";
import { HEAD, Sprite, type ArtName } from "./stack-art";

// Take 5 · One run, read by where it came from. The real step tree of a run fills the right; on the
// left, callouts on leader lines say which part of your stack produces each kind of step, and list
// the tools that feed it. The callouts take turns framing their rows in yellow; pointing holds one.

const SRC = "/images/product-screens/trace-tree-2.webp";
const tools = (id: string) => GROUPS.find((g) => g.id === id)!.tools;
const named = (...names: string[]) => GROUPS.flatMap((g) => g.tools).filter((t) => names.includes(t.name));

/** Rows of the picture, in percent of its height. */
type Box = { top: number; height: number };
const RUN: Box = { top: 33, height: 11 };
const MINI: Box = { top: 46, height: 12.5 };
const CUSTOMER: Box = { top: 59.5, height: 10.5 };
const LOOKUP: Box = { top: 71.5, height: 14 };
const BIG: Box = { top: 86, height: 13.5 };
const TREE: Box = { top: 3, height: 96 };

type Callout = { art: ArtName; title: string; text: string; tools: readonly Tool[]; more?: string; rows: Box[]; aim: number };
const CALLOUTS: readonly Callout[] = [
  { art: "agent", title: "The run", text: "One per agent run, from your framework:", tools: tools("frameworks").slice(0, 6), more: "/integrations", rows: [RUN], aim: 38.5 },
  { art: "model", title: "Model calls", text: "With tokens, cost and time, from:", tools: named("OpenAI", "Anthropic", "Google Gemini", "AWS Bedrock", "Mistral", "LiteLLM", "OpenRouter", "Ollama"), more: "/integrations", rows: [MINI, BIG], aim: 52 },
  { art: "wrench", title: "Tool calls", text: "Input and output of each of your tools, through the SDKs:", tools: named("Python", "TypeScript"), rows: [CUSTOMER, LOOKUP], aim: 65 },
  { art: "spans", title: "Your own spans", text: "Already instrumented? Send them in:", tools: named("OpenTelemetry", "HTTP API"), rows: [TREE], aim: 21 },
];

/** Where each callout sits down the figure, in percent of its height. */
const AT = [10, 36, 62, 88];

export function StackV5() {
  const calm = useCalm();
  const [on, setOn] = useState(0);
  const [held, setHeld] = useState(false);

  useEffect(() => {
    if (held || calm) return;
    const t = setInterval(() => setOn((i) => (i + 1) % CALLOUTS.length), 3200);
    return () => clearInterval(t);
  }, [held, calm]);

  const pick = (i: number) => ({ onMouseEnter: () => { setOn(i); setHeld(true); }, onFocus: () => { setOn(i); setHeld(true); } });
  const alerts = tools("alerts").map((t) => t.name);

  return (
    <section id="works-with" className="px-5 py-24 md:px-10 md:py-32" aria-labelledby="stack-v5-title">
      <div className="mx-auto w-full max-w-[1280px]">
        <h2 id="stack-v5-title" className={`${H2} max-w-[14ch]`}>{HEAD}</h2>
        <p className="mt-6 max-w-[52ch] text-lg leading-8 text-black/75">
          This is one run in Uncoil. Every step in it came from a tool you already use, and each kind has its own way in.
        </p>

        <div className="relative mt-14 grid gap-10 md:mt-20 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:gap-0" onMouseLeave={() => setHeld(false)}>
          <ul className="grid gap-6 lg:block">
            {CALLOUTS.map((c, i) => (
              <li
                key={c.title}
                {...pick(i)}
                className={`grid grid-cols-[2rem_1fr] gap-x-3 transition-opacity duration-300 motion-reduce:transition-none lg:absolute lg:left-0 lg:w-[30%] lg:-translate-y-1/2 ${on === i ? "" : "opacity-55"}`}
                style={{ top: `${AT[i]}%` }}
              >
                <Sprite name={c.art} className="size-7" />
                <div>
                  <h3 className="text-lg font-medium leading-7">{c.title}</h3>
                  <p className="text-[14px] leading-6 text-black/65">
                    {c.text}{" "}
                    {c.tools.map((t, k) => (
                      <Fragment key={t.name}>
                        <Link href={t.href} className="text-black underline decoration-black/25 underline-offset-[3px] hover:decoration-black focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909]">{t.name}</Link>
                        {k < c.tools.length - 1 ? ", " : ""}
                      </Fragment>
                    ))}
                    {c.more && (
                      <>
                        {", "}
                        <Link href={c.more} className="underline decoration-black/25 underline-offset-[3px] hover:text-black focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909]">more</Link>
                      </>
                    )}
                    .
                  </p>
                </div>
              </li>
            ))}
          </ul>

          {/* Leader lines from each callout to the rows it names. */}
          <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 hidden size-full lg:block">
            {CALLOUTS.map((c, i) => (
              <path
                key={c.title}
                d={on === i ? `M31 ${AT[i]} H33 V${c.aim} H36.5` : `M31 ${AT[i]} H32`}
                fill="none"
                stroke={on === i ? "#090909" : "rgba(9,9,9,0.3)"}
                strokeWidth={2}
                style={{ vectorEffect: "non-scaling-stroke" }}
              />
            ))}
          </svg>

          <figure className="relative -order-1 shadow-[12px_12px_0_0_#090909] lg:order-none lg:col-start-2 lg:ml-[2.5%]">
            <Image
              src={SRC}
              alt="The step tree of an order-status run in Uncoil: the agent run, two model calls, two tool calls and the step that failed."
              width={1263}
              height={691}
              sizes="(min-width: 1024px) 820px, 100vw"
              className="block h-auto w-full"
            />
            {CALLOUTS[on].rows.map((r, k) => (
              <motion.span
                key={`${on}-${k}`}
                aria-hidden="true"
                initial={calm ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.4, ease: EASE }}
                className="absolute inset-x-1 border-2 border-[#f4d44d]"
                style={{ top: `${r.top}%`, height: `${r.height}%` }}
              />
            ))}
          </figure>
        </div>

        <div className="mt-16 flex flex-wrap items-center justify-between gap-x-10 gap-y-6 border-t-2 border-[#090909] pt-8 md:mt-20">
          <p className="flex items-center gap-3 text-lg">
            <Sprite name="bell" className="size-7" />
            When a run fails, the alert goes to {alerts.slice(0, -1).join(", ")} or {alerts.at(-1)!.toLowerCase()}.
          </p>
          <Link href="/integrations" className={primary("cream")}>
            See all integrations <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
        </div>
      </div>
    </section>
  );
}
