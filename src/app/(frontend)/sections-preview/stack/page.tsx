import type { ReactNode } from "react";
import { PaperGround } from "@/components/marketing/home/paper";
import { StackV1 } from "@/components/marketing/home/rounds/stack-v1";
import { StackV2 } from "@/components/marketing/home/rounds/stack-v2";
import { StackV3 } from "@/components/marketing/home/rounds/stack-v3";
import { StackV4 } from "@/components/marketing/home/rounds/stack-v4";
import { StackV5 } from "@/components/marketing/home/rounds/stack-v5";
import { integrationPages } from "@/lib/seo-pages";

/** For each integration setup page, the first two things it records, said as one line. */
const CAPTURES = Object.fromEntries(
  integrationPages.map((p) => [`/integrations/${p.slug}`, [p.captures[0], p.captures[1]?.replace(/^\w/, (c) => c.toLowerCase())].filter(Boolean).join(", ")]),
);

/** Hidden, not indexed: five drafts of the works-with section. ?v=1..5 picks one. */
export default async function StackPreview({ searchParams }: { searchParams: Promise<{ v?: string }> }) {
  const { v } = await searchParams;
  const takes: Record<string, ReactNode> = {
    "1": (
      <PaperGround marks="stack">
        <StackV1 />
      </PaperGround>
    ),
    "2": <StackV2 />,
    "3": (
      <PaperGround marks="stack">
        <StackV3 captures={CAPTURES} />
      </PaperGround>
    ),
    "4": (
      <PaperGround marks="stack">
        <StackV4 />
      </PaperGround>
    ),
    "5": (
      <PaperGround marks="works" rich>
        <StackV5 />
      </PaperGround>
    ),
  };
  return <div className="overflow-x-clip bg-[#090909]">{takes[v ?? "1"] ?? takes["1"]}</div>;
}
