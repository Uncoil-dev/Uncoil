"use client";

import { MotionConfig } from "framer-motion";
import { Faq } from "@/components/marketing/home/faq";
import { PAPER as HERO_PAPER } from "@/components/marketing/home/hero";
import { GRID, GRID_RICH, PaperGround } from "@/components/marketing/home/paper";
import { DASHES } from "@/components/marketing/home/rounds/broke-simple";
import { PROOF_ICONS, ProofStrip, type Fact } from "@/components/marketing/home/rounds/proof-strip";
import { ART } from "@/components/marketing/home/rounds/stack-art";
import { SeamBand } from "@/components/marketing/home/seam-band";
import { FiveMinutes } from "./five-minutes";
import { StackFinder } from "./stack-finder";
import { WhatYouGet } from "./what-you-get";
import type { Tile } from "./stack";
import { integrationFaqs } from "./faqs";


/** Am I locked in? Four facts, each linked to the page that backs it. */
const NO_LOCK_IN: readonly Fact[] = [
  { icon: ART.spans, big: "OTel", text: "Standard OpenTelemetry spans go straight in. No agent of ours to run.", href: "/integrations/opentelemetry" },
  { icon: PROOF_ICONS.CODE, big: "MIT", text: "Both SDKs and the app are open source on GitHub.", href: "https://github.com/Uncoil-dev/Uncoil" },
  { icon: PROOF_ICONS.LINES, big: "Export", text: "Take your traces out into storage you control, any time.", href: "/docs/export" },
  { icon: PROOF_ICONS.PIN, big: "Self-host", text: "Run all of it on your own servers, or use our cloud.", href: "/docs/self-hosting" },
];

const INK = { backgroundColor: "#090909" };

/**
 * The integrations page, built from the homepage's parts: the stack finder on the drafting sheet,
 * five minutes to a first trace on a dark band, a real trace on a night panel, the no-lock-in
 * facts, then the questions. Each join between them is a different kind.
 */
export function IntegrationsBody({ tiles }: { tiles: readonly Tile[] }) {
  return (
    <MotionConfig reducedMotion="user">
      <div className="overflow-x-clip bg-[#eceae3]">
        <StackFinder tiles={tiles} />
        <SeamBand from={HERO_PAPER} to={INK} kind="dissolve" seed={3} />
        <FiveMinutes />
        <SeamBand from={INK} to={GRID_RICH} kind="stairs" seed={2} />
        <PaperGround marks="plugs" rich>
          <WhatYouGet />
        </PaperGround>
        <SeamBand from={GRID} to={{ ...DASHES, ...INK }} kind="scan" />
        <ProofStrip facts={NO_LOCK_IN} label="No lock-in, in four facts" />
        <PaperGround marks="wire">
          <Faq items={integrationFaqs.map(({ q, a }) => [q, a] as const)} title="Before you wire it up." eyebrow={false} />
        </PaperGround>
      </div>
    </MotionConfig>
  );
}
