"use client";

import Link from "next/link";
import { useRef } from "react";
import { useInView } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { spritePaths } from "@/components/marketing/home/kit";
import { useCalm } from "@/components/marketing/home/use-calm";
import { H2, LABEL } from "@/components/marketing/home/ui";

const WRAP = "mx-auto w-full max-w-[1280px] px-5 md:px-10";

/** Every way out, each tied to something that exists in the product today, with its own pixel icon. */
export const EXITS = [
  {
    title: "Take all your data",
    body: "One click in project settings downloads every run as JSON. Tables export to CSV.",
    href: "/docs/export",
    link: "How export works",
    icon: [".....##.....", ".....##.....", ".....##.....", ".....##.....", "..#..##..#..", "...#.##.#...", "....####....", ".....##.....", "............", "#..........#", "#yyyyyyyyyy#", "############"],
  },
  {
    title: "Run it yourself",
    body: "The whole product is open source under the MIT license. Host it on your own servers, free.",
    href: "/docs/self-hosting",
    link: "Self-hosting guide",
    icon: ["############", "#..........#", "#.yy.......#", "############", "............", "############", "#..........#", "#.yy.......#", "############", "............", ".....##.....", "...######..."],
  },
  {
    title: "Keep your code",
    body: "Already sending OpenTelemetry spans? Point them at Uncoil, and point them somewhere else just as easily.",
    href: "/integrations",
    link: "Integrations",
    icon: ["...#....#...", "...#....#...", "..########..", "..#......#..", "..#..yy..#..", "..#..yy..#..", "...#....#...", "....####....", ".....##.....", ".....##.....", ".....##.....", "....####...."],
  },
  {
    title: "Cancel anytime",
    body: "Billing in your dashboard opens the Stripe portal. Cancel there, no email and no call.",
    href: "/terms",
    link: "Terms",
    icon: ["..########..", "..#......#..", "..#......#..", "..#......#..", "..#......#..", "..#....yy#..", "..#....yy#..", "..#......#..", "..#......#..", "..#......#..", "..#......#..", "############"],
  },
] as const;

function ExitIcon({ rows }: { rows: readonly string[] }) {
  const { cream, yellow } = spritePaths(rows);
  return (
    <svg viewBox="0 0 12 12" width={44} height={44} shapeRendering="crispEdges" aria-hidden="true">
      <path d={cream} fill="#090909" />
      <path d={yellow} fill="#f4d44d" />
    </svg>
  );
}

/** The box that ticks: empty, then black with a yellow tick once its turn comes. */
function Check({ on, delay }: { on: boolean; delay: number }) {
  return (
    <span aria-hidden="true" className={`grid size-8 place-items-center border-2 border-[#090909] transition-colors duration-300 motion-reduce:transition-none ${on ? "bg-[#090909]" : "bg-transparent"}`} style={{ transitionDelay: on ? `${delay}ms` : "0ms" }}>
      <svg viewBox="0 0 7 7" shapeRendering="crispEdges" className={`size-4 transition-opacity duration-200 ${on ? "opacity-100" : "opacity-0"}`} style={{ transitionDelay: on ? `${delay + 120}ms` : "0ms" }}>
        <path d="M0 3h1v1h1v1h1v-1h1v-1h1v-1h1v-1h1v1h-1v1h-1v1h-1v1h-1v1h-1v-1h-1v-1h-1z" fill="#f4d44d" />
      </svg>
    </span>
  );
}

/**
 * The no-lock-in section: the question a small company gets asked, answered in one line across
 * the page, then the four ways out side by side, each with its own icon and a link to the proof.
 * The boxes tick once, in turn, when the row comes into view.
 */
export function PricingExit() {
  const ref = useRef<HTMLUListElement>(null);
  const seen = useInView(ref, { once: true, amount: 0.35 });
  const calm = useCalm();
  const on = calm || seen;
  return (
    <section aria-labelledby="exit-title" className="py-16 text-[#090909] md:py-20">
      <div className={WRAP}>
        <h2 id="exit-title" className={`max-w-[22ch] ${H2}`}>If Uncoil vanished tomorrow, you&apos;d still be fine.</h2>
        <p className="mt-5 max-w-xl text-[16px] leading-7 text-black/70">A fair question to ask a one-person company. So here is the honest answer.</p>
        <ul ref={ref} className="mt-12 grid gap-[2px] border-2 border-[#090909] bg-[#090909] shadow-[8px_8px_0_0_#090909] sm:grid-cols-2 lg:grid-cols-4">
          {EXITS.map((e, i) => (
            <li key={e.title} className="flex flex-col gap-5 bg-[#eceae3] p-6">
              <div className="flex items-start justify-between">
                <ExitIcon rows={e.icon} />
                <Check on={on} delay={i * 260} />
              </div>
              <div>
                <h3 className="font-pixel text-[1.7rem] leading-none tracking-[-0.05em]">{e.title}</h3>
                <p className="mt-3 text-[15px] leading-6 text-black/75">{e.body}</p>
              </div>
              <Link href={e.href} className={`group mt-auto inline-flex min-h-11 w-fit items-center gap-2 border-b-2 border-[#090909] hover:bg-[#f4d44d] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${LABEL}`}>
                {e.link} <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-1" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
