"use client";

import { appHref } from "@/lib/app-links";
import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { preload } from "react-dom";
import { usePathname } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { AnimatePresence, motion, useMotionValueEvent, useReducedMotion, useScroll } from "framer-motion";
import { useSiteAccount } from "@/components/marketing/use-site-account";
import { useCell } from "@/components/marketing/home/use-grid";
import { NAV_MENUS, NAV_PRICING } from "./nav-links";
import { PhoneMenu } from "@/components/marketing/chrome/phone-menu";
import { buildTrace, findHere } from "./phone-menu/trace";
import { MenuPanel } from "@/components/marketing/chrome/menu-panel";
import { NAV_SLIDE, navOffset } from "@/components/marketing/chrome/nav-slide";
import s from "./landing-nav.module.css";

const menus = NAV_MENUS;
type MenuName = keyof typeof menus;
const names = Object.keys(menus) as MenuName[];
const { sections: SECTIONS } = buildTrace();

const mono = "font-mono uppercase tracking-[0.14em]";
// One focus ring for the whole bar: yellow on black, drawn inside so nothing clips it.
const ring = "focus-visible:outline-1 focus-visible:outline-solid focus-visible:outline-offset-[-1px] focus-visible:outline-[#f4d44d]";

/**
 * The Dissolve lockup, drawn small and light from the vector logo so the bar reads sleek. It is
 * narrow enough to keep its full name at every width beside the menu.
 */
function Logo() {
  return (
    <Link href="/" aria-label="Uncoil home" className={`flex h-11 shrink-0 items-center ${ring} outline-offset-4`}>
      <span className="block w-[124px] overflow-hidden">
        <Image src="/logos/uncoil/uncoil-logo-on-dark.svg" alt="Uncoil" width={124} height={32} unoptimized loading="eager" className="block h-[32px] w-[124px] max-w-none" />
      </span>
    </Link>
  );
}

/** A thin chevron; turns to point up while its menu is open. */
function Caret({ open }: { open: boolean }) {
  return (
    <svg viewBox="0 0 8 5" width={8} height={5} className={`${s.caret} shrink-0 opacity-70 ${open ? "rotate-180" : ""}`} aria-hidden="true">
      <path d="M0.5 0.75 4 4.25 7.5 0.75" fill="none" stroke="currentColor" strokeWidth="1.25" />
    </svg>
  );
}

/** The menu button's icon: three bars stepping in, like the logo's and a trace's spans. */
function BarsIcon() {
  return (
    <svg viewBox="0 0 10 10" width={20} height={20} shapeRendering="crispEdges" aria-hidden="true">
      <rect x="0" y="1" width="10" height="2" fill="currentColor" />
      <rect x="3" y="4" width="7" height="2" fill="#f4d44d" />
      <rect x="5" y="7" width="5" height="2" fill="currentColor" />
    </svg>
  );
}

export function LandingNav({ solidAlways = false }: { solidAlways?: boolean }) {
  const [active, setActive] = useState<MenuName | null>(null);
  const [mobile, setMobile] = useState(false);
  const [solid, setSolid] = useState(false);
  const [hidden, setHidden] = useState(false);
  const { scrollY } = useScroll();
  const account = useSiteAccount();
  const pathname = usePathname();
  const calm = useReducedMotion();
  const cell = useCell();
  const opener = useRef<HTMLButtonElement>(null);
  const header = useRef<HTMLElement>(null);
  const triggers = useRef<Partial<Record<MenuName, HTMLButtonElement | null>>>({});
  const pricing = useRef<HTMLAnchorElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const hoverAt = useRef(0);
  const leaveTimer = useRef<number | undefined>(undefined);
  const here = findHere(SECTIONS, pathname);

  useMotionValueEvent(scrollY, "change", (y) => {
    const prev = scrollY.getPrevious() ?? 0;
    setSolid(y > 40);
    setHidden(y > 400 && y > prev && !active);
  });
  const tucked = hidden && !mobile;
  useEffect(() => () => navOffset.set(0), []);

  // The phone menu closes on any navigation (a tap inside it, Back, a link elsewhere) and when
  // the window grows to the desktop layout, where the navbar shows the menus itself.
  const [shownFor, setShownFor] = useState(pathname);
  if (shownFor !== pathname) {
    setShownFor(pathname);
    if (mobile) setMobile(false);
    if (active) setActive(null);
  }
  useEffect(() => {
    if (!mobile) return;
    const desk = window.matchMedia("(min-width: 1024px)");
    const onDesk = () => desk.matches && setMobile(false);
    desk.addEventListener("change", onDesk);
    return () => desk.removeEventListener("change", onDesk);
  }, [mobile]);
  const closeMobile = useCallback(() => {
    setMobile(false);
    requestAnimationFrame(() => opener.current?.focus());
  }, []);

  // Every menu's picture is fetched the first time any menu opens, so moving to the next menu
  // swaps its contents at once instead of flashing an empty card while the picture loads.
  const open = (name: MenuName | null) => {
    if (name) for (const m of Object.values(NAV_MENUS)) preload(m.img, { as: "image" });
    setActive(name);
  };
  const close = (focusTrigger = false) => {
    const was = active;
    open(null);
    if (focusTrigger && was) triggers.current[was]?.focus();
  };

  // Everything Tab and the arrow keys move between, in bar order.
  const tops = () => [...names.map((n) => triggers.current[n] ?? null), pricing.current].filter((el): el is HTMLButtonElement | HTMLAnchorElement => !!el);
  const panelLinks = () => [...(panel.current?.querySelectorAll<HTMLAnchorElement>("a[href]") ?? [])];

  const onTriggerKey = (name: MenuName, e: KeyboardEvent<HTMLButtonElement>) => {
    const list = tops();
    const at = list.indexOf(e.currentTarget);
    if (e.key === "ArrowDown") {
      e.preventDefault();
      open(name);
      requestAnimationFrame(() => panelLinks()[0]?.focus());
    } else if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      list[(at + (e.key === "ArrowRight" ? 1 : list.length - 1)) % list.length]?.focus();
    } else if (e.key === "Escape" && active) {
      e.preventDefault();
      close(true);
    } else if (e.key === "Tab" && !e.shiftKey && active === name) {
      // The open panel's links come right after its button in the reading order.
      const first = panelLinks()[0];
      if (first) {
        e.preventDefault();
        first.focus();
      }
    }
  };

  const onPanelKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!active) return;
    const links = panelLinks();
    const at = links.indexOf(document.activeElement as HTMLAnchorElement);
    if (e.key === "Escape") {
      e.preventDefault();
      close(true);
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      links[(at + (e.key === "ArrowDown" ? 1 : links.length - 1)) % links.length]?.focus();
    } else if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      links[e.key === "Home" ? 0 : links.length - 1]?.focus();
    } else if (e.key === "Tab" && !e.shiftKey && at === links.length - 1) {
      // Leaving the last link moves on to the next item in the bar and folds the panel.
      const list = tops();
      const next = list[list.indexOf(triggers.current[active] as HTMLButtonElement) + 1];
      if (next) {
        e.preventDefault();
        open(null);
        next.focus();
      }
    } else if (e.key === "Tab" && e.shiftKey && at === 0) {
      e.preventDefault();
      triggers.current[active]?.focus();
    }
  };

  // Escape anywhere closes the open menu; focus leaving the header closes it too.
  useEffect(() => {
    if (!active) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") close(header.current?.contains(document.activeElement));
    };
    const onFocus = (e: FocusEvent) => {
      if (header.current && e.target instanceof Node && !header.current.contains(e.target)) open(null);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("focusin", onFocus);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("focusin", onFocus);
    };
  });

  useEffect(() => () => window.clearTimeout(leaveTimer.current), []);

  const menu = active ? menus[active] : null;

  return (
    <>
      <motion.header
        ref={header}
        className="fixed inset-x-0 top-0 z-50"
        animate={{ y: tucked ? -90 : 0 }}
        transition={NAV_SLIDE}
        onUpdate={(latest) => navOffset.set(Number(latest.y) || 0)}
        style={{ "--c": `${cell}px` } as CSSProperties}
        onMouseEnter={() => window.clearTimeout(leaveTimer.current)}
        onMouseLeave={() => {
          window.clearTimeout(leaveTimer.current);
          leaveTimer.current = window.setTimeout(() => open(null), 140);
        }}
      >
        {/* The rule under the bar is an inset shadow, so the bar is exactly 64px tall, the height of the spacer under it. */}
        <div className={`relative transition-colors duration-300 ${solidAlways || solid || active ? "bg-[#090909] shadow-[inset_0_-1px_0_rgb(236_234_227/0.15)]" : "bg-transparent"}`}>
          <nav className="mx-auto flex h-16 max-w-[1440px] items-center gap-4 px-5 md:px-8" aria-label="Main">
            <Logo />
            <ul className="hidden h-full min-w-0 flex-1 items-stretch justify-center lg:flex">
              {names.map((name, i) => {
                const isOpen = active === name;
                const isHere = here?.section === i;
                return (
                  <li key={name} className="relative flex">
                    <button
                      ref={(el) => {
                        triggers.current[name] = el;
                      }}
                      type="button"
                      onMouseEnter={() => {
                        hoverAt.current = performance.now();
                        open(name);
                      }}
                      onClick={() => {
                        // A tap or click right after the pointer opened the menu keeps it open.
                        if (isOpen && performance.now() - hoverAt.current < 500) return;
                        open(isOpen ? null : name);
                      }}
                      onKeyDown={(e) => onTriggerKey(name, e)}
                      onFocus={() => active && active !== name && open(null)}
                      aria-expanded={isOpen}
                      aria-controls="site-menu-panel"
                      className={`group relative flex h-full items-center gap-2 whitespace-nowrap px-3 text-[11px] xl:px-5 ${mono} ${ring} ${isOpen ? "text-[#eceae3]" : "text-[#eceae3]/70 hover:text-[#eceae3]"}`}
                    >
                      {name}
                      {isHere && <span className="sr-only">(current section)</span>}
                      <Caret open={isOpen} />
                      <span className={`${s.mark} pointer-events-none absolute inset-x-0 bottom-0 bg-[#f4d44d] ${isOpen || isHere ? "scale-x-100" : "scale-x-0 group-hover:scale-x-100"}`} style={{ height: 2 }} aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
              <li className="relative flex">
                <Link
                  ref={pricing}
                  href={NAV_PRICING.href}
                  onMouseEnter={() => open(null)}
                  onFocus={() => active && open(null)}
                  aria-current={here?.section === names.length ? "page" : undefined}
                  className={`group relative flex h-full items-center gap-2 whitespace-nowrap px-3 text-[11px] text-[#eceae3]/70 hover:text-[#eceae3] xl:px-5 ${mono} ${ring}`}
                >
                  {NAV_PRICING.label}
                  <span className={`${s.mark} pointer-events-none absolute inset-x-0 bottom-0 bg-[#f4d44d] ${here?.section === names.length ? "scale-x-100" : "scale-x-0 group-hover:scale-x-100"}`} style={{ height: 2 }} aria-hidden="true" />
                </Link>
              </li>
            </ul>
            {/* The margin keeps Pricing clear of Sign in: wider than the gap between two menu items. */}
            <div className="ml-auto flex shrink-0 items-center gap-2 lg:ml-4">
              {account.signedIn ? (
                <>
                  <button type="button" onClick={() => void account.signOut()} className={`hidden h-11 items-center whitespace-nowrap px-3 text-[10px] text-[#eceae3]/75 hover:text-[#eceae3] sm:inline-flex ${mono} ${ring}`}>
                    Sign out
                  </button>
                  <Link href={account.dashboardHref} className={`group hidden h-11 items-center gap-2 whitespace-nowrap bg-[#f4d44d] px-4 text-[10px] text-[#090909] hover:bg-[#fff4b5] min-[480px]:inline-flex ${mono} focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-[#eceae3]`}>
                    Dashboard <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none" aria-hidden="true" />
                  </Link>
                </>
              ) : (
                <>
                  <Link href="/cloud?next=/sign-in" className={`hidden h-11 items-center whitespace-nowrap px-3 text-[10px] text-[#eceae3]/75 hover:text-[#eceae3] sm:inline-flex ${mono} ${ring}`}>
                    Sign in
                  </Link>
                  <Link href={appHref("/sign-up")} className={`group hidden h-11 items-center gap-2 whitespace-nowrap bg-[#f4d44d] px-4 text-[10px] text-[#090909] hover:bg-[#fff4b5] min-[480px]:inline-flex ${mono} focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-[#eceae3]`}>
                    Start free <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none" aria-hidden="true" />
                  </Link>
                </>
              )}
              <button
                ref={opener}
                type="button"
                onClick={() => setMobile(true)}
                aria-label="Open menu"
                aria-expanded={mobile}
                aria-haspopup="dialog"
                className={`flex size-11 items-center justify-center border border-[#eceae3]/30 text-[#eceae3] hover:border-[#eceae3] lg:hidden ${ring}`}
              >
                <BarsIcon />
              </button>
            </div>
          </nav>

          {/* The panel slides open from under the bar and folds back the same way. Moving between
              menus keeps it open and swaps what is inside at once, with no fade. */}
          <AnimatePresence>
            {menu && active && (
              <motion.div
                key="panel"
                ref={panel}
                id="site-menu-panel"
                role="region"
                aria-label={`${active} menu`}
                onKeyDown={onPanelKey}
                initial={calm ? false : { clipPath: "inset(0 0 100% 0)" }}
                animate={{ clipPath: "inset(0 0 0% 0)" }}
                exit={calm ? { opacity: 0, transition: { duration: 0 } } : { clipPath: "inset(0 0 100% 0)", transition: { duration: 0.2, ease: [0.4, 0, 1, 1] } }}
                transition={{ duration: 0.34, ease: [0.16, 1, 0.3, 1] }}
                className="absolute inset-x-0 top-full hidden bg-[#090909] text-[#eceae3] lg:block"
              >
                <MenuPanel name={active} menu={menu} onPick={() => open(null)} />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </motion.header>

      {/* The page dims while a menu is open, so the menu and the page are easy to tell apart. */}
      <div className={`pointer-events-none fixed inset-0 z-40 hidden bg-[#090909]/70 transition-opacity duration-300 motion-reduce:transition-none lg:block ${active ? "opacity-100" : "opacity-0"}`} aria-hidden="true" />

      <AnimatePresence>{mobile && <PhoneMenu key="phone-menu" currentPath={pathname} signedIn={account.signedIn} dashboardHref={account.dashboardHref} onSignOut={() => void account.signOut()} onClose={closeMobile} />}</AnimatePresence>
    </>
  );
}
