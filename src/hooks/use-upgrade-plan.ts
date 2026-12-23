"use client";

import { useQuery } from "convex/react";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import type { PaidPlan } from "@/lib/billing-links";

/**
 * The plan an upgrade button for this project should offer, so checkout never refuses it: Team from Pro, and from Free
 * Pro, or Team when Pro would not cover the project. Null when there is nothing higher, undefined while it is loading.
 */
export function useUpgradePlan(projectId: string | undefined, planTier: string | undefined): PaidPlan | null | undefined {
  const onlyTeam = useQuery(api.projects.onlyTeamCovers, projectId && planTier === "free" ? { projectId: projectId as Id<"projects"> } : "skip");
  if (planTier === "pro") return "team";
  if (planTier !== "free") return planTier === undefined ? undefined : null;
  if (projectId && onlyTeam === undefined) return undefined;
  return onlyTeam === true ? "team" : "pro";
}
