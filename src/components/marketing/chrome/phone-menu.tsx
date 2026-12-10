"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, Check, Copy, X } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { appHref } from "@/lib/app-links";
import { LABEL, primary } from "@/components/marketing/home/ui";
import { NAV_MENUS, NAV_PRICING } from "@/components/marketing/landing/nav-links";
import { buildTrace, findHere } from "@/components/marketing/landing/phone-menu/trace";
import { SETUP_PROMPT } from "@/components/marketing/landing/setup-prompt";
import { MenuEdge, PageIcon } from "./page-icon";

const { sections: SECTIONS } = buildTrace();
const MENUS = Object.entries(NAV_MENUS);
const focus = "outline-offset-[-2px] focus-visible:outline-2 focus-visible:outline-[#f4d44d]";
const EASE = [0.16, 1, 0.3, 1] as const;

/** A 3x5 pixel chevron pointing right, or left for Back. */
function Chevron({ back = false }: { back?: boolean }) {
  return (
    <svg viewBox="0 0 3 5" width={9} height={15} shapeRendering="crispEdges" className={`shrink-0 opacity-70 ${back ? "rotate-180" : ""}`} aria-hidden="true">
      <path d="M0 0h1v1H0zM1 1h1v1H1zM2 2h1v1H2zM1 3h1v1H1zM0 4h1v1H0z" fill="currentColor" />
    </svg>
  );
}

/** Sections and their pages slide sideways: forward into a section, back out of it. */
const slide = {
  enter: (dir: number) => ({ x: dir * 28, opacity: 0 }),
  still: { x: 0, opacity: 1 },
  leave: (dir: number) => ({ x: dir * -28, opacity: 0 }),
};

/**
 * The phone menu, a full screen in the same pixel style as the desktop menus: a short list of
 * sections; tapping one slides in its pages, each with its own icon in a box and a one-line
 * description, and the section's featured page last. Opened on a page inside a section, it starts
 * on that section. The buttons stay pinned at the bottom.
 */
export function PhoneMenu({
  currentPath,
  signedIn,
  dashboardHref = appHref("/dashboard"),
  onSignOut,
  onClose,
}: {
  currentPath: string;
  signedIn: boolean;
  dashboardHref?: string;
  onSignOut?: () => void;
  onClose: () => void;
}) {
  const here = findHere(SECTIONS, currentPath);
  const calm = useReducedMotion();
  const [open, setOpen] = useState<number | null>(here && here.section < MENUS.length ? here.section : null);
  const [copy, setCopy] = useState<"idle" | "copied" | "blocked">("idle");
  const root = useRef<HTMLDivElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const backBtn = useRef<HTMLButtonElement>(null);
  const sectionBtns = useRef<(HTMLButtonElement | null)[]>([]);
  const lastOpen = useRef<number | null>(open);

  // Moving into a section puts focus on Back; going back puts it on the section left.
  useEffect(() => {
    if (open === null) {
      if (lastOpen.current !== null) sectionBtns.current[lastOpen.current]?.focus();
    } else if (lastOpen.current !== open) backBtn.current?.focus();
    lastOpen.current = open;
  }, [open]);
  const back = () => setOpen(null);

  // Focus in, trap Tab, close on Escape and on Back, lock page scroll.
  useEffect(() => {
    closeBtn.current?.focus();
    const html = document.documentElement;
    const prev = [html.style.overflow, document.body.style.overflow];
    html.style.overflow = "hidden";
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key !== "Tab" || !root.current) return;
      const items = [...root.current.querySelectorAll<HTMLElement>("a[href], button, textarea")].filter((el) => el.getClientRects().length > 0);
      const first = items[0];
      const last = items[items.length - 1];
      const inside = root.current.contains(document.activeElement);
      if (e.shiftKey && (!inside || document.activeElement === first)) {
        e.preventDefault();
        last?.focus();
      } else if (!e.shiftKey && (!inside || document.activeElement === last)) {
        e.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    window.addEventListener("popstate", onClose);
    return () => {
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("popstate", onClose);
      [html.style.overflow, document.body.style.overflow] = prev;
      window.clearTimeout(timer.current);
    };
  }, [onClose]);

  useEffect(() => {
    if (copy === "blocked") box.current?.select();
  }, [copy]);

  async function copyPrompt() {
    try {
      if (!navigator.clipboard) throw new Error("no clipboard");
      await navigator.clipboard.writeText(SETUP_PROMPT);
      setCopy("copied");
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopy("idle"), 2400);
    } catch {
      setCopy("blocked");
    }
  }

  const onPricing = here?.section === MENUS.length;

  return (
    <motion.div
      ref={root}
      data-lenis-prevent
      role="dialog"
      aria-modal="true"
      aria-label="Menu"
      initial={calm ? false : { clipPath: "inset(0 0 100% 0)" }}
      animate={{ clipPath: "inset(0 0 0% 0)" }}
      exit={calm ? { opacity: 0, transition: { duration: 0 } } : { clipPath: "inset(0 0 100% 0)", transition: { duration: 0.22, ease: [0.4, 0, 1, 1] } }}
      transition={{ duration: 0.38, ease: EASE }}
      className="fixed inset-0 z-[80] flex flex-col bg-[#090909] text-[#eceae3]"
    >
      <div className="flex h-16 shrink-0 items-center justify-between pl-5 pr-2">
        <Link href="/" onClick={onClose} aria-label="Uncoil home" className={`flex h-11 items-center ${focus}`}>
          <Image src="/logos/uncoil/uncoil-logo-crisp-on-dark.svg" alt="Uncoil" width={204} height={38} unoptimized className="block h-[30px] w-auto" />
        </Link>
        <button ref={closeBtn} type="button" onClick={onClose} aria-label="Close menu" className="flex size-12 shrink-0 items-center justify-center bg-[#f4d44d] text-[#090909] outline-offset-2 focus-visible:outline-2 focus-visible:outline-[#eceae3]">
          <X className="size-6" aria-hidden="true" />
        </button>
      </div>
      <MenuEdge className="shrink-0" />

      <nav aria-label="Site" className="relative min-h-0 flex-1 overflow-hidden">
        <AnimatePresence initial={false} mode="popLayout" custom={open === null ? -1 : 1}>
          {open === null ? (
            <motion.ul key="sections" custom={-1} variants={slide} initial="enter" animate="still" exit="leave" transition={{ duration: calm ? 0 : 0.2, ease: EASE }} className="absolute inset-0 overflow-y-auto overscroll-contain pt-3">
              {MENUS.map(([name], s) => (
                <li key={name}>
                  <button
                    ref={(el) => {
                      sectionBtns.current[s] = el;
                    }}
                    type="button"
                    onClick={() => setOpen(s)}
                    aria-controls="phone-menu-pages"
                    className={`flex h-16 w-full items-center justify-between px-5 text-left active:bg-[#eceae3] active:text-[#090909] ${focus}`}
                  >
                    <span className="flex items-center gap-3">
                      <span className="font-pixel text-[2rem] leading-none tracking-[-0.06em]">{name}</span>
                      {here?.section === s && <span className="size-2.5 bg-[#f4d44d]" aria-label="You are here" />}
                    </span>
                    <Chevron />
                  </button>
                </li>
              ))}
              <li>
                <Link href={NAV_PRICING.href} onClick={onClose} aria-current={onPricing ? "page" : undefined} className={`flex h-16 items-center justify-between px-5 active:bg-[#eceae3] active:text-[#090909] ${focus}`}>
                  <span className="flex items-center gap-3">
                    <span className="font-pixel text-[2rem] leading-none tracking-[-0.06em]">{NAV_PRICING.label}</span>
                    {onPricing && <span className="size-2.5 bg-[#f4d44d]" aria-hidden="true" />}
                  </span>
                </Link>
              </li>
            </motion.ul>
          ) : (
            <motion.div key={`pages-${open}`} id="phone-menu-pages" custom={1} variants={slide} initial="enter" animate="still" exit="leave" transition={{ duration: calm ? 0 : 0.2, ease: EASE }} className="absolute inset-0 overflow-y-auto overscroll-contain px-5 pb-6 pt-4">
              <button ref={backBtn} type="button" onClick={back} className={`${LABEL} -ml-1 flex h-10 items-center gap-2 px-1 text-[#eceae3]/70 ${focus}`}>
                <Chevron back /> Back
              </button>
              <h2 className="mt-1 font-pixel text-[2.25rem] leading-none tracking-[-0.06em]">{MENUS[open][0]}</h2>
              <ul className="mt-5 grid gap-1">
                {MENUS[open][1].links.map(([title, body, href], i) => {
                  const isHere = here?.section === open && here.link === i;
                  return (
                    <li key={href}>
                      <Link href={href} onClick={onClose} aria-current={isHere ? "page" : undefined} className={`-mx-2 flex items-center gap-4 p-2 active:bg-[#eceae3] active:text-[#090909] ${focus} ${isHere ? "bg-[#f4d44d] text-[#090909]" : ""}`}>
                        <span className={`flex size-12 shrink-0 items-center justify-center border-2 ${isHere ? "border-[#090909]" : "border-[#eceae3]/30"}`}>
                          <PageIcon menu={MENUS[open][0]} index={i} scale={0.6} className={isHere ? "[&>path:last-child]:fill-[#090909]" : ""} />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block font-pixel text-[1.35rem] leading-none tracking-[-0.05em]">{title}</span>
                          <span className="mt-1 block text-[13px] leading-[18px] opacity-70">{body}</span>
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
              <Link href={MENUS[open][1].feature.href} onClick={onClose} className={`relative mt-5 flex min-h-[104px] flex-col justify-end overflow-hidden border-2 border-[#eceae3] p-4 ${focus}`}>
                <Image src={MENUS[open][1].img} alt="" fill unoptimized sizes="100vw" className="object-cover opacity-60 [image-rendering:pixelated]" />
                <span className="absolute inset-0 bg-[linear-gradient(to_right,#090909_30%,rgba(9,9,9,0.3)_100%)]" aria-hidden="true" />
                <span className={`absolute left-0 top-0 bg-[#f4d44d] px-3 py-1.5 text-[#090909] ${LABEL}`}>Featured</span>
                <span className="relative font-pixel text-[1.35rem] leading-none tracking-[-0.05em]">{MENUS[open][1].feature.title}</span>
                <span className={`relative mt-2 flex items-center gap-2 text-[#f4d44d] ${LABEL}`}>
                  {MENUS[open][1].feature.label} <ArrowRight className="size-3.5" aria-hidden="true" />
                </span>
              </Link>
            </motion.div>
          )}
        </AnimatePresence>
      </nav>

      <div className="grid shrink-0 gap-3 border-t-2 border-[#eceae3] bg-[#090909] p-4 pb-[max(16px,env(safe-area-inset-bottom))]">
        {copy === "blocked" && (
          <div className="grid gap-2 border-2 border-[#eceae3] p-3">
            <p className={`${LABEL} text-[#eceae3]/70`}>Copy blocked · select the prompt and copy it</p>
            <textarea ref={box} readOnly value={SETUP_PROMPT} rows={5} aria-label="Setup prompt" className="w-full resize-none bg-[#090909] p-2 font-mono text-[11px] leading-5 text-[#eceae3] outline outline-1 outline-[#eceae3]/20 focus:outline-[#f4d44d]" />
            <button type="button" onClick={() => setCopy("idle")} className={`${LABEL} h-12 border-2 border-[#eceae3]`}>
              Done
            </button>
          </div>
        )}
        <Link href={signedIn ? dashboardHref : appHref("/sign-up")} onClick={onClose} className={`${primary("ink")} !w-full !justify-between`}>
          {signedIn ? "Dashboard" : "Start free"} <ArrowRight className="size-5" aria-hidden="true" />
        </Link>
        <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3">
          <button type="button" onClick={copyPrompt} className={`${LABEL} flex h-12 min-w-0 items-center justify-between gap-2 border-2 px-4 outline-offset-2 focus-visible:outline-2 focus-visible:outline-[#f4d44d] ${copy === "copied" ? "border-[#eceae3] bg-[#eceae3] text-[#090909]" : "border-[#eceae3]"}`}>
            <span className="truncate">{copy === "copied" ? "Copied · paste it in" : "Copy setup prompt"}</span>
            {copy === "copied" ? <Check className="size-4 shrink-0" aria-hidden="true" /> : <Copy className="size-4 shrink-0" aria-hidden="true" />}
          </button>
          {signedIn ? (
            <button type="button" onClick={onSignOut} className={`${LABEL} flex h-12 items-center border-2 border-[#eceae3] px-4 outline-offset-2 focus-visible:outline-2 focus-visible:outline-[#f4d44d]`}>
              Sign out
            </button>
          ) : (
            <Link href="/cloud?next=/sign-in" onClick={onClose} className={`${LABEL} flex h-12 items-center border-2 border-[#eceae3] px-4 outline-offset-2 focus-visible:outline-2 focus-visible:outline-[#f4d44d]`}>
              Sign in
            </Link>
          )}
        </div>
        <span className="sr-only" role="status">
          {copy === "copied" ? "Setup prompt copied" : ""}
        </span>
      </div>
    </motion.div>
  );
}
