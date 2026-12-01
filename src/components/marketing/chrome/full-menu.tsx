"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowRight } from "lucide-react";
import { appHref } from "@/lib/app-links";
import {
  NAV_MENUS,
  NAV_PRICING,
} from "@/components/marketing/landing/nav-links";
import { BAYER4 } from "@/components/marketing/home/dissolve";
import { PixelField } from "./pixel-field";
import { StepMark, pad } from "./step-line";

type MenuName = keyof typeof NAV_MENUS;
const NAMES = Object.keys(NAV_MENUS) as MenuName[];
const mono = "font-mono uppercase tracking-[0.14em]";
const ring =
  "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-[#f4d44d]";
const CELL = 28;
const WIPE_MS = 620;

/**
 * Paints the screen over in pixels, left to right in a dithered order, with a yellow leading edge.
 * `dir` 1 covers the page, -1 uncovers it. Calls `done` when the last pixel lands.
 */
function runWipe(c: HTMLCanvasElement | null, dir: 1 | -1, done: () => void) {
  const ctx = c?.getContext("2d");
  if (!c || !ctx) return done();
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches)
    return done();
  c.width = window.innerWidth;
  c.height = window.innerHeight;
  const cols = Math.ceil(c.width / CELL);
  const rows = Math.ceil(c.height / CELL);
  const start = performance.now();
  const frame = (now: number) => {
    const t = Math.min(1, (now - start) / WIPE_MS);
    ctx.clearRect(0, 0, c.width, c.height);
    for (let y = 0; y < rows; y++)
      for (let x = 0; x < cols; x++) {
        const when = (x / cols) * 0.7 + (BAYER4[y % 4][x % 4] / 16) * 0.3;
        const p = dir === 1 ? t - when : when - t + 0.08;
        if (p <= 0) continue;
        ctx.fillStyle = p < 0.08 ? "#f4d44d" : "#090909";
        ctx.fillRect(x * CELL, y * CELL, CELL, CELL);
      }
    if (t < 1) requestAnimationFrame(frame);
    else {
      if (dir === -1) ctx.clearRect(0, 0, c.width, c.height);
      done();
    }
  };
  requestAnimationFrame(frame);
}

/** The menu button and the full-screen menu it opens. */
export function FullMenu() {
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState(false);
  const [at, setAt] = useState(0);
  const canvas = useRef<HTMLCanvasElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const wipe = useCallback(
    (dir: 1 | -1, done: () => void) => runWipe(canvas.current, dir, done),
    [],
  );

  // Pixels cover the page, the menu swaps in underneath, then the pixels clear to reveal it.
  const show = () => {
    setOpen(true);
    requestAnimationFrame(() =>
      wipe(1, () => {
        setShown(true);
        wipe(-1, () => {});
      }),
    );
  };
  const hide = useCallback(() => {
    wipe(1, () => {
      setShown(false);
      setOpen(false);
      wipe(-1, () => button.current?.focus());
    });
  }, [wipe]);

  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => e.key === "Escape" && hide();
    document.addEventListener("keydown", key);
    document.documentElement.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", key);
      document.documentElement.style.overflow = "";
    };
  }, [open, hide]);

  const name = NAMES[at];
  const word = useMemo(() => ({ text: name }), [name]);

  return (
    <>
      <button
        ref={button}
        type="button"
        onClick={show}
        aria-expanded={open}
        aria-haspopup="dialog"
        className={`group hidden h-11 items-center gap-3 border border-[#eceae3]/30 px-4 text-[11px] text-[#eceae3] hover:border-[#f4d44d] lg:inline-flex ${mono} ${ring}`}
      >
        <svg
          viewBox="0 0 10 10"
          width={16}
          height={16}
          shapeRendering="crispEdges"
          aria-hidden="true"
        >
          <rect x="0" y="1" width="10" height="2" fill="currentColor" />
          <rect
            x="3"
            y="4"
            width="7"
            height="2"
            fill="#f4d44d"
            className="transition-transform group-hover:-translate-x-[3px]"
          />
          <rect
            x="5"
            y="7"
            width="5"
            height="2"
            fill="currentColor"
            className="transition-transform group-hover:-translate-x-[5px]"
          />
        </svg>
        Menu
      </button>
      {typeof document !== "undefined" &&
        createPortal(
          <>
            <canvas
              ref={canvas}
              className="pointer-events-none fixed inset-0 z-[70]"
              aria-hidden="true"
            />
            {open && (
              <div
                role="dialog"
                aria-modal="true"
                aria-label="Site menu"
                className={`fixed inset-0 z-[60] overflow-y-auto bg-[#090909] text-[#eceae3] ${shown ? "visible" : "invisible"}`}
              >
                <div className="mx-auto flex min-h-full max-w-[1440px] flex-col px-8 pb-8 pt-6">
                  <div className="flex items-center justify-between">
                    <span
                      className={`${mono} flex items-center gap-3 text-[10px] text-[#eceae3]/45`}
                    >
                      <span
                        className="size-2 bg-[#f4d44d]"
                        aria-hidden="true"
                      />
                      uncoil.dev / {name.toLowerCase()}
                    </span>
                    <button
                      type="button"
                      onClick={hide}
                      className={`h-11 border border-[#eceae3]/30 px-4 text-[11px] hover:border-[#f4d44d] ${mono} ${ring}`}
                    >
                      Close · esc
                    </button>
                  </div>

                  <div className="mt-10 grid flex-1 grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] gap-16">
                    {/* Sections on a vertical run line; the line is lit down to the one in use. */}
                    <nav aria-label="Sections" className="relative pl-10">
                      <span
                        className="absolute bottom-6 left-[4px] top-6 border-l border-dashed border-[#eceae3]/20"
                        aria-hidden="true"
                      />
                      <span
                        className="absolute left-[3.5px] top-6 w-[2px] bg-[#f4d44d] transition-[height] duration-500 ease-[cubic-bezier(.16,1,.3,1)]"
                        style={{
                          height: `calc(${(at / NAMES.length) * 100}% - ${at ? 0 : 0}px)`,
                        }}
                        aria-hidden="true"
                      />
                      <ul>
                        {NAMES.map((n, i) => (
                          <li
                            key={n}
                            className="relative"
                            style={{ transitionDelay: `${i * 50}ms` }}
                          >
                            <span className="absolute -left-10 top-1/2 -translate-y-1/2">
                              <StepMark state={i <= at ? "done" : "next"} />
                            </span>
                            <button
                              type="button"
                              onMouseEnter={() => setAt(i)}
                              onFocus={() => setAt(i)}
                              onClick={() => setAt(i)}
                              className={`group flex w-full items-baseline gap-5 py-1 text-left ${ring}`}
                            >
                              <span
                                className={`${mono} w-6 text-[11px] ${i === at ? "text-[#f4d44d]" : "text-[#eceae3]/35"}`}
                              >
                                {pad(i + 1)}
                              </span>
                              <span
                                className={`font-pixel text-[clamp(3rem,6.6vw,6.75rem)] leading-[1.02] tracking-[-0.06em] transition-all duration-300 ${i === at ? "translate-x-3 text-[#eceae3]" : "text-[#eceae3]/25 group-hover:text-[#eceae3]/60"}`}
                              >
                                {n}
                              </span>
                            </button>
                          </li>
                        ))}
                        <li className="relative">
                          <span className="absolute -left-10 top-1/2 -translate-y-1/2">
                            <StepMark state="next" />
                          </span>
                          <Link
                            href={NAV_PRICING.href}
                            onClick={hide}
                            className={`flex items-baseline gap-5 py-1 ${ring}`}
                          >
                            <span
                              className={`${mono} w-6 text-[11px] text-[#eceae3]/35`}
                            >
                              {pad(NAMES.length + 1)}
                            </span>
                            <span className="font-pixel text-[clamp(3rem,6.6vw,6.75rem)] leading-[1.02] tracking-[-0.06em] text-[#eceae3]/25 hover:text-[#f4d44d]">
                              {NAV_PRICING.label}
                            </span>
                          </Link>
                        </li>
                      </ul>
                    </nav>

                    {/* The pages in the section, with its name drawn in pixels that gather each time it changes. */}
                    <div className="flex flex-col justify-between gap-10 border-l border-[#eceae3]/12 pl-12">
                      <div
                        key={name}
                        className="w-[min(100%,420px)] opacity-90"
                      >
                        <PixelField source={word} cols={110} label={name} />
                      </div>
                      <ul key={`${name}-links`} className="grid">
                        {NAV_MENUS[name].links.map(([title, body, href], j) => (
                          <li
                            key={href}
                            className="animate-[chromeIn_.5s_cubic-bezier(.16,1,.3,1)_both] border-t border-[#eceae3]/12"
                            style={{ animationDelay: `${j * 45}ms` }}
                          >
                            <Link
                              href={href}
                              onClick={hide}
                              className={`group flex items-center justify-between gap-6 py-3.5 ${ring}`}
                            >
                              <span>
                                <span className="block text-xl tracking-[-0.01em] group-hover:text-[#f4d44d]">
                                  {title}
                                </span>
                                <span className="block text-[13px] text-[#eceae3]/45">
                                  {body}
                                </span>
                              </span>
                              <ArrowRight
                                className="size-4 -translate-x-2 text-[#f4d44d] opacity-0 transition-all group-hover:translate-x-0 group-hover:opacity-100"
                                aria-hidden="true"
                              />
                            </Link>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>

                  <div
                    className={`mt-10 flex items-center justify-between border-t border-[#eceae3]/12 pt-6 text-[10px] text-[#eceae3]/45 ${mono}`}
                  >
                    <span>First trace in five minutes</span>
                    <Link
                      href={appHref("/sign-up")}
                      onClick={hide}
                      className={`group inline-flex h-12 items-center gap-3 bg-[#f4d44d] px-6 text-[11px] text-[#090909] hover:bg-[#fff4b5] ${ring}`}
                    >
                      Start free{" "}
                      <ArrowRight
                        className="size-4 transition-transform group-hover:translate-x-1"
                        aria-hidden="true"
                      />
                    </Link>
                  </div>
                </div>
              </div>
            )}
          </>,
          document.body,
        )}
    </>
  );
}
