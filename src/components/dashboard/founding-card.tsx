"use client";

import { useQuery } from "convex/react";
import { useProjectAccess } from "@/components/dashboard/project-access";

import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";

/**
 * Billing-page reminder of the founding-member deal; rendered only while the coupon is live. The code works in checkout,
 * and only the person who pays for this project, without a running subscription, goes through checkout, so everyone else does not see the offer.
 */
export function FoundingCard({ projectId }: { projectId: string }) {
  const project = useQuery(api.projects.getProjectById, { projectId: projectId as Id<"projects"> });
  const { canPay } = useProjectAccess(projectId);
  const status = project?.stripeSubscriptionStatus;
  if (!canPay || project?.planTier !== "free" || (status && status !== "canceled")) return null;
  return (
    <div className="flex flex-wrap items-center gap-3 border border-[#F4D44D]/50 bg-[#0E1115] px-5 py-4 text-[13px] text-[#E6E9EE]" data-testid="founding-card">
      <span className="bg-[#F4D44D] px-2 py-1 font-mono text-[9px] uppercase tracking-[0.14em] text-[#0B0D10]">Founding members</span>
      <p>The first 20 paying teams get 40% off Pro or Team, for as long as they stay. Use FOUNDING40 at checkout.</p>
    </div>
  );
}
