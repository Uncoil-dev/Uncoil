"use client";

import Link from "next/link";
import { useQuery } from "convex/react";
import { api } from "convex/_generated/api";
import { ATTENTION_LABEL, attentionHref, attentionKind, type AttentionKind } from "./attention-items";

const KIND_COLOR: Record<AttentionKind, string> = {
  failure: "text-[#FF8A8A]",
  cost: "text-[#F4D44D]",
  slow: "text-[#F4D44D]",
  other: "text-[#8B93A1]",
};

export type NeedsAttentionProps = { projects: { _id: string; name: string }[] };

export function NeedsAttention({ projects }: NeedsAttentionProps) {
  const items = useQuery(api.alerts.listNeedingAttention, projects.length ? {} : "skip");

  return (
    <section aria-labelledby="needs-attention-title" className="border border-[#1F242C] bg-[#0E1115]">
      <h2 id="needs-attention-title" className="border-b border-[#1F242C] px-4 py-2 font-mono text-[11px] uppercase tracking-widest text-[#8B93A1]">
        Needs attention
      </h2>
      {items === undefined ? (
        <p className="px-4 py-6 font-mono text-xs text-[#6B7380]">Checking your projects...</p>
      ) : items.length === 0 ? (
        <p className="px-4 py-6 text-[13px] text-[#8B93A1]">
          <span className="mr-2 text-[#5BE3A0]">●</span>All clear. No failed runs, cost spikes or alerts waiting.
        </p>
      ) : (
        <ul>
          {items.map((item) => {
            const kind = attentionKind(item.type);
            return (
              <li key={item._id} className="border-b border-[#1F242C] last:border-b-0">
                <Link
                  href={attentionHref(item.projectId, item.runId)}
                  className="grid grid-cols-[84px_1fr_auto] items-center gap-3 px-4 py-2.5 text-[13px] text-[#E6E9EE] hover:bg-[#111418] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4D44D]"
                >
                  <span className={`font-mono text-[11px] uppercase ${KIND_COLOR[kind]}`}>{ATTENTION_LABEL[kind]}</span>
                  <span className="min-w-0 truncate">{item.message}</span>
                  <span className="truncate font-mono text-[11px] text-[#6B7380]">{item.projectName}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
