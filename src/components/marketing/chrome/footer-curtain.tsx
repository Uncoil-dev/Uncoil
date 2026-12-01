"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ArrowRight, ArrowUp } from "lucide-react";
import { appHref } from "@/lib/app-links";
import { FOOTER_GROUPS, LOGO_SOURCE } from "./links";
import { FinePrint } from "./footer-variants";
import { PixelField } from "./pixel-field";
import { StepLine } from "./step-line";

const mono = "font-mono uppercase tracking-[0.14em]";
const ring = "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-[#f4d44d]";

function subscribeMinute(cb: () => void) {
  const id = window.setInterval(cb, 15000);
  return () => window.clearInterval(id);
}
const osloTime = () => new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Oslo" }).format(new Date());

/**
 * A full-screen footer that sits under the page and is uncovered as the page scrolls away, like a
 * curtain. The links run along the error page's step line, and the Dissolve logo gathers from
 * loose pixels the moment the footer comes into view.
 */
export function FooterCurtain() {
  const [at, setAt] = useState(0);
  const [seen, setSeen] = useState(false);
  const box = useRef<HTMLElement>(null);
  const time = useSyncExternalStore(subscribeMinute, osloTime, () => "");

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => {
      if (e.intersectionRatio > 0.35) {
        setSeen(true);
        io.disconnect();
      }
    }, { threshold: [0, 0.35, 0.6] });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <footer ref={box} className="relative h-[100svh] min-h-[760px] bg-[#090909] text-[#eceae3]" style={{ clipPath: "polygon(0 0, 100% 0, 100% 100%, 0 100%)" }}>
      <div className="fixed bottom-0 left-0 flex h-[100svh] min-h-[760px] w-full flex-col">
        <div className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col px-5 pt-10 md:px-10">
          <div className={`${mono} flex flex-wrap items-center justify-between gap-4 text-[10px] text-[#eceae3]/50`}>
            <span className="flex items-center gap-3">
              <span className="size-2 animate-pulse bg-[#f4d44d]" aria-hidden="true" />
              All systems normal
              <span className="text-[#eceae3]/25">·</span>
              Oslo {time}
            </span>
            <button
              type="button"
              onClick={() => window.scrollTo({ top: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" })}
              className={`inline-flex h-10 items-center gap-2 border border-[#eceae3]/25 px-4 hover:border-[#f4d44d] hover:text-[#eceae3] ${ring}`}
            >
              Back to top <ArrowUp className="size-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="mt-10 flex flex-wrap items-end justify-between gap-8">
            <p className="font-pixel text-[clamp(2.5rem,5.4vw,5rem)] leading-[0.92] tracking-[-0.06em]">
              Every run, <span className="text-[#f4d44d]">step by step.</span>
            </p>
            <Link href={appHref("/sign-up")} className={`group inline-flex h-12 items-center gap-3 bg-[#f4d44d] px-6 text-[11px] text-[#090909] hover:bg-[#fff4b5] ${mono} ${ring}`}>
              Start free <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
            </Link>
          </div>

          <nav aria-label="Footer" className="mt-10">
            <StepLine
              count={FOOTER_GROUPS.length}
              at={at}
              onAt={setAt}
              items={(i) => {
                const [title, links] = FOOTER_GROUPS[i];
                return (
                  <div className="pr-4">
                    <p className={`${mono} mt-1 text-[11px] ${i === at ? "text-[#eceae3]" : "text-[#eceae3]/55"}`}>{title}</p>
                    <ul className="mt-4 grid gap-0.5">
                      {links.map(([label, href]) => (
                        <li key={href}>
                          <Link href={href} className={`inline-flex min-h-8 items-center text-[15px] text-[#eceae3]/60 transition-colors hover:text-[#f4d44d] ${ring}`}>{label}</Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              }}
            />
          </nav>

          <div className="mt-auto pt-6">{seen ? <PixelField source={LOGO_SOURCE} cols={204} label="Uncoil" /> : <div className="aspect-[204/38]" />}</div>
          <FinePrint />
        </div>
      </div>
    </footer>
  );
}
