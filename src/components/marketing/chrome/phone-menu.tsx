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
import { TrailScene } from "./trail-scene";
import { PhoneAll, PhoneTabs, usePhoneLayout } from "./phone-menu-options";

const { sections: SECTIONS } = buildTrace();
const MENUS = Object.entries(NAV_MENUS);
const focus = "outline-offset-[-2px] focus-visible:outline-2 focus-visible:outline-[#f4d44d]";
const EASE = [0.16, 1, 0.3, 1] as const;

/** A 5x5 pixel plus that loses its upright when its section is open. */
function Fold({ open }: { open: boolean }) {
  return (
    <svg viewBox="0 0 5 5" width={20} height={20} shapeRendering="crispEdges" className="shrink-0" aria-hidden="true">
      <rect x="0" y="2" width="5" height="1" fill="currentColor" />
      {!open && <rect x="2" y="0" width="1" height="5" fill="currentColor" />}
    </svg>
  );
}

/**
 * The phone menu, a full screen in the same pixel style as the desktop menus: each section is a
 * ruled row that turns cream when open and unfolds its pages, every page with its own icon. The
 * robot walks the night path above the buttons. One section is open at a time.
 */
export function PhoneMenu({ currentPath, signedIn, onClose }: { currentPath: string; signedIn: boolean; onClose: () => void }) {
  const here = findHere(SECTIONS, currentPath);
  const calm = useReducedMotion();
  const layout = usePhoneLayout();
  const [open, setOpen] = useState<number | null>(here && here.section < MENUS.length ? here.section : layout === 1 ? null : 0);
  const [copy, setCopy] = useState<"idle" | "copied" | "blocked">("idle");
  const root = useRef<HTMLDivElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const timer = useRef<number | undefined>(undefined);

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
  const tidy = layout === 1;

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

      {layout === 2 ? (
        <PhoneTabs here={here} onClose={onClose} />
      ) : layout === 3 ? (
        <PhoneAll here={here} onClose={onClose} />
      ) : (
      <nav aria-label="Site" className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <ul>
          {MENUS.map(([name, menu], s) => {
            const isOpen = open === s;
            return (
              <li key={name} className="border-b-2 border-[#eceae3]">
                <button
                  type="button"
                  onClick={() => setOpen(isOpen ? null : s)}
                  aria-expanded={isOpen}
                  aria-controls={`phone-menu-${s}`}
                  className={`flex ${tidy ? "h-14" : "h-[68px]"} w-full items-center justify-between px-5 text-left transition-colors duration-150 motion-reduce:transition-none ${focus} ${isOpen ? "bg-[#eceae3] text-[#090909]" : ""}`}
                >
                  <span className="flex items-baseline gap-3">
                    <span className={`font-pixel ${tidy ? "text-[1.75rem]" : "text-[2.25rem]"} leading-none tracking-[-0.06em]`}>{name}</span>
                    {here?.section === s && <span className="size-2.5 bg-[#f4d44d] outline outline-2 outline-[#090909]" aria-hidden="true" />}
                  </span>
                  <Fold open={isOpen} />
                </button>
                <AnimatePresence initial={false}>
                  {isOpen && (
                    <motion.ul
                      id={`phone-menu-${s}`}
                      initial={calm ? false : { height: 0 }}
                      animate={{ height: "auto" }}
                      exit={calm ? { height: 0, transition: { duration: 0 } } : { height: 0 }}
                      transition={{ duration: 0.3, ease: EASE }}
                      className="overflow-hidden"
                    >
                      {menu.links.map(([title, body, href], i) => {
                        const isHere = here?.section === s && here.link === i;
                        return (
                          <li key={href} className="border-t border-[#eceae3]/25 first:border-t-2 first:border-[#eceae3]">
                            <Link href={href} onClick={onClose} aria-current={isHere ? "page" : undefined} className={`flex items-center gap-4 px-5 py-3 active:bg-[#eceae3] active:text-[#090909] ${focus} ${isHere ? "bg-[#f4d44d] text-[#090909]" : ""}`}>
                              <PageIcon menu={name} index={i} scale={0.75} className={isHere ? "[&>path:last-child]:fill-[#090909]" : ""} />
                              <span className="min-w-0 flex-1">
                                <span className="block font-pixel text-[1.5rem] leading-none tracking-[-0.05em]">{title}</span>
                                <span className="mt-1.5 block text-[13px] leading-[18px] opacity-70">{body}</span>
                              </span>
                              <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
                            </Link>
                          </li>
                        );
                      })}
                      <li className="border-t-2 border-[#eceae3]">
                        <Link href={menu.feature.href} onClick={onClose} className={`relative flex min-h-[112px] flex-col justify-end overflow-hidden p-5 ${focus}`}>
                          <Image src={menu.img} alt="" fill unoptimized sizes="100vw" className="object-cover opacity-70 [image-rendering:pixelated]" />
                          <span className="absolute inset-0 bg-[linear-gradient(to_right,#090909_25%,rgba(9,9,9,0.35)_100%)]" aria-hidden="true" />
                          <span className={`absolute left-0 top-0 bg-[#f4d44d] px-3 py-1.5 text-[#090909] ${LABEL}`}>Featured</span>
                          <span className="relative font-pixel text-[1.5rem] leading-none tracking-[-0.05em]">{menu.feature.title}</span>
                          <span className={`relative mt-2 flex items-center gap-2 text-[#f4d44d] ${LABEL}`}>
                            {menu.feature.label} <ArrowRight className="size-3.5" aria-hidden="true" />
                          </span>
                        </Link>
                      </li>
                    </motion.ul>
                  )}
                </AnimatePresence>
              </li>
            );
          })}
          <li className="border-b-2 border-[#eceae3]">
            <Link href={NAV_PRICING.href} onClick={onClose} aria-current={onPricing ? "page" : undefined} className={`flex h-[68px] items-center justify-between px-5 active:bg-[#eceae3] active:text-[#090909] ${focus} ${onPricing ? "bg-[#f4d44d] text-[#090909]" : ""}`}>
              <span className="font-pixel text-[2.25rem] leading-none tracking-[-0.06em]">{NAV_PRICING.label}</span>
              <ArrowRight className="size-5" aria-hidden="true" />
            </Link>
          </li>
        </ul>
      </nav>
      )}

      {layout === 0 && <TrailScene loop className="h-[72px] shrink-0 [@media(max-height:620px)]:hidden" />}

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
        <Link href={appHref(signedIn ? "/dashboard" : "/sign-up")} onClick={onClose} className={`${primary("ink")} !w-full !justify-between`}>
          {signedIn ? "Dashboard" : "Start free"} <ArrowRight className="size-5" aria-hidden="true" />
        </Link>
        <div className={`grid gap-3 ${signedIn ? "grid-cols-1" : "grid-cols-[minmax(0,1fr)_auto]"}`}>
          <button type="button" onClick={copyPrompt} className={`${LABEL} flex h-12 min-w-0 items-center justify-between gap-2 border-2 px-4 outline-offset-2 focus-visible:outline-2 focus-visible:outline-[#f4d44d] ${copy === "copied" ? "border-[#eceae3] bg-[#eceae3] text-[#090909]" : "border-[#eceae3]"}`}>
            <span className="truncate">{copy === "copied" ? "Copied · paste it in" : "Copy setup prompt"}</span>
            {copy === "copied" ? <Check className="size-4 shrink-0" aria-hidden="true" /> : <Copy className="size-4 shrink-0" aria-hidden="true" />}
          </button>
          {!signedIn && (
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
