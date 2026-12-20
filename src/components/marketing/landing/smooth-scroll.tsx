"use client";

import { useEffect } from "react";

type Glide = {
  animatedScroll: number;
  raf: (time: number) => void;
  scrollTo: (target: number, options: { immediate: boolean; force: boolean }) => void;
  destroy: () => void;
};

type LinkClick = Pick<MouseEvent, "button" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey" | "defaultPrevented">;
type LinkTarget = { href: string; target: string; download: boolean };

/* True when a click on this link opens another page in the same tab. A glide that is
   still easing would otherwise keep writing its old scroll spot after the next page
   mounts, so the visitor lands far down that page instead of at its top. Hash links on
   the same page and clicks that open a new tab or a download keep the glide. */
export function clickOpensAnotherPage(click: LinkClick, link: LinkTarget, here: string): boolean {
  if (click.defaultPrevented || click.button !== 0) return false;
  if (click.metaKey || click.ctrlKey || click.shiftKey || click.altKey) return false;
  if (link.download || (link.target !== "" && link.target !== "_self")) return false;
  const from = new URL(here);
  const to = new URL(link.href, from);
  return to.origin !== from.origin || to.pathname !== from.pathname || to.search !== from.search;
}

/* Gentle inertia scroll for the landing page only. It moves the real page scroll,
   so the scroll-driven animations and the sticky nav keep working unchanged.
   Touch devices keep native scrolling; reduced-motion users get none of this. */
export function SmoothScroll() {
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (query.matches) return;

    let lenis: Glide | undefined;
    let frame = 0;
    let cancelled = false;
    const onChange = () => query.matches && lenis?.destroy();

    // Freeze the glide where it is before the router moves to the next page.
    const onClick = (event: MouseEvent) => {
      const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!lenis || !(anchor instanceof HTMLAnchorElement)) return;
      const link = { href: anchor.href, target: anchor.target, download: anchor.hasAttribute("download") };
      if (clickOpensAnotherPage(event, link, window.location.href)) lenis.scrollTo(lenis.animatedScroll, { immediate: true, force: true });
    };

    // Lenis loads once the browser is idle, so it stays out of the first render.
    const start = async () => {
      const { default: Lenis } = await import("lenis");
      if (cancelled) return;
      lenis = new Lenis({ lerp: 0.14, wheelMultiplier: 0.9, anchors: true });
      frame = requestAnimationFrame(function raf(time) {
        lenis?.raf(time);
        frame = requestAnimationFrame(raf);
      });
    };
    const hasIdle = "requestIdleCallback" in window;
    const idle = hasIdle ? window.requestIdleCallback(() => void start(), { timeout: 2000 }) : window.setTimeout(() => void start(), 1000);

    query.addEventListener("change", onChange);
    document.addEventListener("click", onClick, true);
    return () => {
      cancelled = true;
      if (hasIdle) window.cancelIdleCallback(idle);
      else window.clearTimeout(idle);
      query.removeEventListener("change", onChange);
      document.removeEventListener("click", onClick, true);
      cancelAnimationFrame(frame);
      lenis?.destroy();
    };
  }, []);

  return null;
}
