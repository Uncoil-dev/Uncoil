"use client";

import { useState } from "react";
import { MotionConfig } from "framer-motion";
import { GRID, INK_GRID, PaperGround } from "@/components/marketing/home/paper";
import { PAPER } from "@/components/marketing/home/hero";
import { SeamBand } from "@/components/marketing/home/seam-band";
import { ReferHero } from "./refer-hero";
import { ReferSheet } from "./refer-sheet";
import { ReferTrip } from "./refer-trip";

const INK = { backgroundColor: "#090909" };

/**
 * The /refer page, built from the homepage's parts. Three sections, one question each: how do I make
 * a link, what happens when someone opens it, and what it does not do. The handle typed at the top
 * is shared, so the trip below shows the visitor's own code.
 */
export function ReferPage() {
  const [handle, setHandle] = useState("");
  return (
    <MotionConfig reducedMotion="user">
      <div className="overflow-x-clip bg-[#eceae3]">
        <ReferHero handle={handle} onHandle={setHandle} />
        <SeamBand from={PAPER} to={INK} kind="stairs" seed={5} />
        <ReferTrip handle={handle} />
        <SeamBand from={INK} to={GRID} kind="dissolve" seed={12} />
        <PaperGround marks="fine">
          <ReferSheet />
        </PaperGround>
        <SeamBand from={GRID} to={INK_GRID} kind="scan" seed={4} />
      </div>
    </MotionConfig>
  );
}
