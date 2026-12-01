"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowRight } from "lucide-react";
import { appHref } from "@/lib/app-links";
import { loopWhileVisible } from "@/components/marketing/landing/dither-ember";
import { FOOTER_GROUPS } from "../links";
import { BIG, Legal, SMALL } from "./footer-takes";

const mono = "font-mono text-[10px] uppercase tracking-[0.14em]";
const box = "mx-auto max-w-[1440px] px-5 md:px-8";
const ALL = [...BIG, ...SMALL];
const art = "[image-rendering:pixelated]";

function Logo({ className = "" }: { className?: string }) {
  return <Image src="/logos/uncoil/uncoil-logo-crisp-on-dark.svg" alt="Uncoil" width={204} height={38} unoptimized className={`block h-[38px] w-[204px] max-w-none ${className}`} />;
}

function Group({ i, align = "left" }: { i: number; align?: "left" | "right" }) {
  const [title, links] = FOOTER_GROUPS[i];
  return (
    <div className={align === "right" ? "lg:text-right" : ""}>
      <p className={`text-white/50 ${mono}`}>
        <span className="text-[#f4d44d]">0{i + 1}</span> / {title}
      </p>
      <ul className="mt-3 grid gap-0.5">
        {links.map(([label, href]) => (
          <li key={href}>
            <Link href={href} className="text-sm leading-6 text-white/65 transition-colors hover:text-[#f4d44d]">{label}</Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** City: the pixel city stands in the middle of the footer, and the links are the streets on either side of it. */
export function FooterCity() {
  return (
    <footer className="bg-[#090909] text-[#eceae3]">
      <div className={`${box} pt-10`}>
        <nav aria-label="Footer" className="grid items-center gap-10 lg:grid-cols-[1fr_minmax(0,640px)_1fr]">
          <div className="grid gap-10">
            <Group i={0} />
            <Group i={1} />
          </div>
          <div className="order-first lg:order-none">
            <div className="relative aspect-[1401/1002]">
              <Image src="/images/landing/cost-city.png" alt="" fill unoptimized sizes="640px" className={`object-contain ${art}`} />
            </div>
            <div className="relative z-10 flex flex-col items-center gap-6 text-center">
              <p className="font-pixel text-[clamp(1.75rem,3vw,2.75rem)] leading-tight tracking-[-0.06em]">Every run is a building.</p>
              <Link href={appHref("/sign-up")} className={`group inline-flex h-12 items-center gap-3 bg-[#f4d44d] px-6 text-black hover:bg-[#fff4b5] ${mono}`}>
                Start free <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
              </Link>
            </div>
          </div>
          <div className="grid gap-10">
            <Group i={2} align="right" />
            <Group i={3} align="right" />
          </div>
        </nav>
        <ul className={`mt-12 flex flex-wrap justify-center gap-x-8 gap-y-3 border-t border-white/15 py-6 text-white/55 ${mono}`}>
          {FOOTER_GROUPS[4][1].map(([label, href]) => (
            <li key={href}>
              <Link href={href} className="hover:text-[#f4d44d]">{label}</Link>
            </li>
          ))}
        </ul>
        <Legal />
      </div>
    </footer>
  );
}

const GAP = 22;

/** A field of dots that swells and turns yellow around the pointer, with a slow wave passing through when left alone. */
function DotField() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    const pointer = { x: -1e4, y: -1e4 };
    const move = (e: PointerEvent) => {
      const r = c.getBoundingClientRect();
      pointer.x = e.clientX - r.left;
      pointer.y = e.clientY - r.top;
    };
    const leave = () => {
      pointer.x = -1e4;
    };
    const draw = (ms: number) => {
      const w = c.clientWidth;
      const h = c.clientHeight;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (c.width !== w * dpr || c.height !== h * dpr) {
        c.width = w * dpr;
        c.height = h * dpr;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      for (let y = GAP / 2; y < h; y += GAP)
        for (let x = GAP / 2; x < w; x += GAP) {
          const d = Math.hypot(x - pointer.x, y - pointer.y);
          const near = Math.max(0, 1 - d / 170);
          const wave = (Math.sin(x * 0.012 + y * 0.02 - ms * 0.0012) + 1) / 2;
          const size = 2 + near * 12 + wave * 2;
          ctx.fillStyle = near > 0.05 ? `rgba(244,212,77,${0.35 + near * 0.65})` : `rgba(236,234,227,${0.1 + wave * 0.16})`;
          ctx.fillRect(Math.round(x - size / 2), Math.round(y - size / 2), Math.round(size), Math.round(size));
        }
    };
    const host = c.parentElement ?? c;
    host.addEventListener("pointermove", move);
    host.addEventListener("pointerleave", leave);
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (still) draw(0);
    const stop = still ? () => {} : loopWhileVisible(c, draw);
    return () => {
      stop();
      host.removeEventListener("pointermove", move);
      host.removeEventListener("pointerleave", leave);
    };
  }, []);
  return <canvas ref={ref} className="absolute inset-0 size-full" aria-hidden="true" />;
}

/** Field: the whole footer is a field of dots that reacts to the mouse. One big button in the middle, links along the bottom. */
export function FooterField() {
  return (
    <footer className="bg-[#090909] text-[#eceae3]">
      <div className="relative h-[520px] overflow-hidden border-y border-white/15">
        <DotField />
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-6 text-center">
          <p className={`bg-[#090909] px-3 py-1 text-white/55 ${mono}`}>Move your mouse</p>
          <Link href={appHref("/sign-up")} className="group pointer-events-auto flex items-center gap-6 bg-[#090909] px-8 py-4 font-pixel text-[clamp(3rem,8vw,7.5rem)] leading-none tracking-[-0.06em] transition-colors hover:bg-[#f4d44d] hover:text-[#090909]">
            Start free <ArrowRight className="size-[0.6em] transition-transform group-hover:translate-x-3" aria-hidden="true" />
          </Link>
        </div>
      </div>
      <div className={box}>
        <nav aria-label="Footer" className="flex flex-wrap items-center justify-between gap-x-10 gap-y-6 py-8">
          <Logo />
          <ul className={`flex flex-1 flex-wrap justify-end gap-x-7 gap-y-3 text-white/60 ${mono}`}>
            {ALL.map(([label, href]) => (
              <li key={href}>
                <Link href={href} className="transition-colors hover:text-[#f4d44d]">{label}</Link>
              </li>
            ))}
          </ul>
        </nav>
        <Legal />
      </div>
    </footer>
  );
}

type Visit = { path: string; load: number; seconds: number; depth: number };

/** What this visitor did on this page, measured in their own browser: load time, time on page and how far they scrolled. */
function useVisit(): Visit | null {
  const [visit, setVisit] = useState<Visit | null>(null);
  useEffect(() => {
    let depth = 0;
    const read = () => {
      const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      depth = Math.max(depth, max > 0 ? Math.min(1, window.scrollY / max) : 1);
      setVisit({ path: window.location.pathname, load: Math.round(nav?.domContentLoadedEventEnd ?? 0), seconds: Math.round(performance.now() / 1000), depth });
    };
    const id = window.setInterval(read, 1000);
    window.addEventListener("scroll", read, { passive: true });
    return () => {
      window.clearInterval(id);
      window.removeEventListener("scroll", read);
    };
  }, []);
  return visit;
}

/** Visit: the footer shows the visitor a trace of their own visit to this page, the way Uncoil shows an agent's run. */
export function FooterVisit() {
  const v = useVisit();
  const rows = [
    ["page.load", v ? v.path : "…", v ? `${v.load} ms` : "…", v ? Math.min(1, v.load / 3000) : 0],
    ["read", "time on this page", v ? `${v.seconds} s` : "…", v ? Math.min(1, v.seconds / 120) : 0],
    ["scroll", "how far you got", v ? `${Math.round(v.depth * 100)} %` : "…", v ? v.depth : 0],
    ["footer.reached", "you are here", "now", 1],
  ] as const;
  return (
    <footer className="bg-[#090909] text-[#eceae3]">
      <div className={`${box} pt-16`}>
        <div className="grid gap-12 lg:grid-cols-[1.25fr_1fr]">
          <div>
            <p className="font-pixel text-[clamp(2.5rem,5vw,4.75rem)] leading-[0.9] tracking-[-0.06em]">
              Your visit,<br />as a <span className="text-[#f4d44d]">trace.</span>
            </p>
            <ol className="mt-10 border-t border-white/15 font-mono text-[13px]">
              {rows.map(([step, note, value, share], i) => (
                <li key={step} className="grid grid-cols-[2rem_9rem_1fr_5rem] items-center gap-4 border-b border-white/15 py-3.5">
                  <span className="text-[#f4d44d]">0{i + 1}</span>
                  <span>{step}</span>
                  <span className="relative h-6">
                    <span className={`absolute inset-y-0 left-0 transition-[width] duration-700 ${i === 3 ? "bg-[#f4d44d]" : "bg-[#eceae3]/20"}`} style={{ width: `${Math.max(2, share * 100)}%` }} aria-hidden="true" />
                    <span className={`relative flex h-full items-center px-2 text-[11px] ${i === 3 ? "text-[#090909]" : "text-white/55"}`}>{note}</span>
                  </span>
                  <span className="text-right tabular-nums">{value}</span>
                </li>
              ))}
            </ol>
            <p className="mt-5 max-w-lg text-sm leading-6 text-white/50">Counted in your browser just now and not sent anywhere. Uncoil draws this for every step your agent takes.</p>
          </div>
          <nav aria-label="Footer" className="flex flex-col justify-between gap-10 lg:border-l lg:border-white/15 lg:pl-12">
            <ul className="grid grid-cols-2 gap-x-8 gap-y-1">
              {ALL.map(([label, href]) => (
                <li key={href}>
                  <Link href={href} className="font-pixel text-2xl leading-9 tracking-[-0.05em] text-[#eceae3]/75 transition-colors hover:text-[#f4d44d]">{label}</Link>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap items-center justify-between gap-6">
              <Logo />
              <Link href={appHref("/sign-up")} className={`group inline-flex h-12 items-center gap-3 bg-[#f4d44d] px-6 text-black hover:bg-[#fff4b5] ${mono}`}>
                Trace your agent <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
              </Link>
            </div>
          </nav>
        </div>
        <div className="mt-12">
          <Legal />
        </div>
      </div>
    </footer>
  );
}

const BOARD = [...ALL, ["Start free", appHref("/sign-up")] as const];
const CELLS = 12;

/** Board: the links on a station departure board, one letter per flap. The row you point at flips to yellow. */
export function FooterBoard() {
  return (
    <footer className="bg-[#090909] text-[#eceae3]">
      <div className={`${box} pt-14`}>
        <div className={`flex items-center justify-between border-b border-white/15 pb-4 text-white/55 ${mono}`}>
          <span className="flex items-center gap-2">
            <span className="size-1.5 animate-pulse bg-[#f4d44d]" aria-hidden="true" />
            Departures · where to next
          </span>
          <Logo />
        </div>
        <nav aria-label="Footer" className="grid gap-x-16 gap-y-1.5 py-8 lg:grid-cols-2">
          {BOARD.map(([label, href], i) => (
            <Link key={href} href={href} aria-label={label} className="group flex items-center gap-4">
              <span className={`w-6 text-[#f4d44d] ${mono}`}>{String(i + 1).padStart(2, "0")}</span>
              <span className="flex gap-[3px]" aria-hidden="true">
                {label.toUpperCase().padEnd(CELLS).slice(0, CELLS).split("").map((ch, k) => (
                  <span key={k} className="relative flex h-11 w-8 items-center justify-center bg-[#eceae3]/[0.08] font-mono text-xl transition-colors duration-150 group-hover:bg-[#f4d44d] group-hover:text-[#090909] group-focus-visible:bg-[#f4d44d] group-focus-visible:text-[#090909]" style={{ transitionDelay: `${k * 18}ms` }}>
                    {ch}
                    <span className="absolute inset-x-0 top-1/2 h-px bg-[#090909]" />
                  </span>
                ))}
              </span>
              <span className={`hidden flex-1 border-b border-dotted border-white/20 sm:block`} aria-hidden="true" />
              <span className={`text-white/45 group-hover:text-[#f4d44d] ${mono}`}>{i === BOARD.length - 1 ? "Boarding" : "Open"}</span>
            </Link>
          ))}
        </nav>
        <Legal />
      </div>
    </footer>
  );
}

const BARS = [
  [100, [0, 1]],
  [74, [2, 3]],
  [44, [4]],
] as const;

/** Bars: the three bars of the logo, blown up to fill the footer, with the links written on them. */
export function FooterBars() {
  return (
    <footer className="overflow-hidden bg-[#090909] text-[#090909]">
      <nav aria-label="Footer" className={`${box} grid gap-5 pt-16`}>
        {BARS.map(([width, groups], b) => (
          <div key={b} className="ml-auto flex min-h-[150px]" style={{ width: `${width}%` }}>
            <span className="w-40 shrink-0 bg-[conic-gradient(#f4d44d_25%,transparent_0_50%,#f4d44d_0_75%,transparent_0)] bg-[length:20px_20px] [mask-image:linear-gradient(to_right,transparent,black)]" aria-hidden="true" />
            <div className="flex flex-1 flex-wrap items-center gap-x-14 gap-y-4 bg-[#f4d44d] px-8 py-6">
              {groups.map((g) => (
                <div key={g} className="min-w-0 flex-1">
                  <p className="font-pixel text-[clamp(1.75rem,2.6vw,2.5rem)] leading-none tracking-[-0.06em]">{FOOTER_GROUPS[g][0]}</p>
                  <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-[15px]">
                    {FOOTER_GROUPS[g][1].map(([label, href]) => (
                      <li key={href}>
                        <Link href={href} className="underline-offset-4 hover:underline">{label}</Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        ))}
      </nav>
      <div className={`${box} text-[#eceae3]`}>
        <div className="flex flex-wrap items-end justify-between gap-6 pb-10 pt-12">
          <Image src="/logos/uncoil/uncoil-name-on-dark.svg" alt="Uncoil" width={600} height={160} unoptimized className="h-auto w-[min(60vw,520px)]" />
          <Link href={appHref("/sign-up")} className={`group inline-flex h-12 items-center gap-3 border border-[#eceae3]/30 px-6 hover:border-[#f4d44d] hover:text-[#f4d44d] ${mono}`}>
            Start free <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
          </Link>
        </div>
        <Legal />
      </div>
    </footer>
  );
}
