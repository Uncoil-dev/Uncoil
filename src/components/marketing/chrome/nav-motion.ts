"use client";

import { useSyncExternalStore } from "react";
import type { TargetAndTransition, Transition } from "framer-motion";

const OUT = [0.4, 0, 1, 1] as const;
const IN = [0.16, 1, 0.3, 1] as const;

export type NavMotion = {
  /** How the open panel enters and leaves (desktop panel and the phone sheet). */
  enter: { initial: TargetAndTransition; animate: TargetAndTransition; exit: TargetAndTransition; transition: Transition };
  /** Seconds the phone sections take to fold open. */
  fold: number;
  /** Fade the panel's content when moving from one menu to the next. */
  swap: boolean;
  /** The robot walks the path; otherwise the scene is a still picture. */
  walk: boolean;
  /** The featured picture zooms and arrows nudge on hover. */
  hover: boolean;
  /** Milliseconds for the page behind to dim. */
  dim: number;
};

const wipe = (open: number, close: number): NavMotion["enter"] => ({
  initial: { clipPath: "inset(0 0 100% 0)" },
  animate: { clipPath: "inset(0 0 0% 0)" },
  exit: { clipPath: "inset(0 0 100% 0)", transition: { duration: close, ease: OUT } },
  transition: { duration: open, ease: IN },
});

export const NAV_MOTIONS: readonly NavMotion[] = [
  // 0: the shipped motion.
  { enter: wipe(0.34, 0.2), fold: 0.3, swap: true, walk: true, hover: true, dim: 300 },
  // 1: Fade. The panel simply appears; nothing inside moves.
  {
    enter: { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0, transition: { duration: 0.09, ease: OUT } }, transition: { duration: 0.12, ease: IN } },
    fold: 0.16,
    swap: false,
    walk: false,
    hover: false,
    dim: 120,
  },
  // 2: Short fold. The same slide open and fold shut, about twice as fast; nothing inside moves.
  { enter: wipe(0.18, 0.12), fold: 0.18, swap: false, walk: false, hover: false, dim: 180 },
  // 3: Short fold with the robot still walking.
  { enter: wipe(0.18, 0.12), fold: 0.18, swap: false, walk: true, hover: false, dim: 180 },
];

const never = () => () => {};
function readPick() {
  const n = Number(new URLSearchParams(window.location.search).get("navmotion"));
  return Number.isInteger(n) && n > 0 && n < NAV_MOTIONS.length ? n : 0;
}

/** The menu motion to use; `?navmotion=N` picks a preview option. */
export function useNavMotion(): NavMotion {
  return NAV_MOTIONS[useSyncExternalStore(never, readPick, () => 0)];
}
