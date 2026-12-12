import { motionValue } from "framer-motion";

/** How the site navbar slides away on scroll down and back on scroll up. */
export const NAV_SLIDE = { duration: 0.3, ease: [0.16, 1, 0.3, 1] } as const;

/** The navbar's height in pixels. */
export const NAV_HEIGHT = 64;

/** The navbar's live vertical offset, frame by frame, while it slides. */
export const navOffset = motionValue(0);

/**
 * Where a bar pinned under the navbar sits for a given navbar offset: on the navbar's bottom
 * edge while any of it shows, then on the top of the window once it has slid away.
 */
export function underNav(offset: number) {
  return Math.max(0, offset + NAV_HEIGHT);
}
