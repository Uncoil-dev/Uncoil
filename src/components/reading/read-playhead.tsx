"use client";

import { motion, useScroll, useTransform } from "framer-motion";
import { navOffset, underNav } from "@/components/marketing/chrome/nav-slide";

/**
 * A thin yellow reading line pinned under the navbar. It follows the navbar's own offset
 * frame by frame, so when the navbar slides away the line rides up with it and stops at the
 * top edge, and comes back down with it on the way back.
 */
export function ReadPlayhead() {
  const { scrollYProgress } = useScroll();
  const y = useTransform(navOffset, underNav);
  return (
    <motion.div
      className="pointer-events-none fixed inset-x-0 top-0 z-40 h-[2px] bg-[#090909]/15"
      style={{ y }}
      aria-hidden="true"
      data-reading-bar=""
    >
      <motion.div className="h-full origin-left bg-[#f4d44d]" style={{ scaleX: scrollYProgress }} />
    </motion.div>
  );
}
