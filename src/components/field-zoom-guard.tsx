"use client";

import { useEffect } from "react";
import { isAppleTouch, viewportContent } from "@/lib/field-zoom";

/**
 * Safari on an iPhone zooms the page in when a field with text under 16px is tapped, and leaves it zoomed, so the
 * page then scrolls sideways. A zoom limit set as the finger lands on a field stops that. Touching anything else
 * takes the limit off, so pinching to zoom keeps working.
 */
export function FieldZoomGuard() {
  useEffect(() => {
    if (!isAppleTouch(navigator.userAgent, navigator.maxTouchPoints)) return;
    const onTouch = (event: TouchEvent) => {
      const viewport = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
      if (!viewport) return;
      const field = event.target instanceof Element && event.target.closest("input, textarea, select, label") !== null;
      const next = viewportContent(viewport.content, field);
      if (viewport.content !== next) viewport.content = next;
    };
    document.addEventListener("touchstart", onTouch, { passive: true, capture: true });
    return () => document.removeEventListener("touchstart", onTouch, { capture: true });
  }, []);
  return null;
}
