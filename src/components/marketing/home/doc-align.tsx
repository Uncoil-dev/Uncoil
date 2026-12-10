"use client";

import { useEffect } from "react";

/** Background offset that puts a grid's first line where it would fall if it began at the top of the page. */
export function docOffset(top: number) {
  return `center ${-Math.round(top)}px`;
}

/**
 * Lines up the drafting grids of every section as one sheet. Each `[data-doc-grid]` element gets its
 * grid shifted by its own distance from the top of the page, so lines run unbroken across sections
 * and seams while the grid still scrolls with the page, together with the marks drawn on it.
 */
export function DocAlign() {
  useEffect(() => {
    let raf = 0;
    const align = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const y = window.scrollY;
        document.querySelectorAll<HTMLElement>("[data-doc-grid]").forEach((el) => {
          el.style.backgroundPosition = docOffset(el.getBoundingClientRect().top + y);
        });
      });
    };
    align();
    const ro = new ResizeObserver(align);
    ro.observe(document.body);
    window.addEventListener("load", align);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); window.removeEventListener("load", align); };
  }, []);
  return null;
}
