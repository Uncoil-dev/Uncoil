"use client";

import { useQuery } from "convex/react";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { DEMO_PROJECT_ID } from "@/lib/demo/demo-config";

/**
 * What the signed-in person may do in this project, so pages leave out buttons the server would refuse.
 * Everything is false until the answer arrives, and `known` tells that apart from a real no. The public demo is no real
 * project, so it never asks: the server refuses its id, which would break the page.
 */
export function useProjectAccess(projectId: string) {
  const access = useQuery(api.projects.myAccess, projectId && projectId !== DEMO_PROJECT_ID ? { projectId: projectId as Id<"projects"> } : "skip");
  return { canChange: access?.canChange ?? false, canAdmin: access?.canAdmin ?? false, canPay: access?.canPay ?? false, known: Boolean(access) };
}

const WHO = {
  change: "Your role can look but not change anything here. Ask a developer or an admin in your workspace.",
  run: "Your role can read prompts but not run them. Ask a developer or an admin in your workspace.",
  admin: "Only a workspace owner or admin, or the person who created this project, can change this.",
  pay: "Only the person who created this project can change its plan, or the person who created the workspace when their Team plan covers it.",
} as const;

/** One line that says who can make the change, shown in place of the buttons. */
export function RoleNote({ need, className = "" }: { need: keyof typeof WHO; className?: string }) {
  return <p role="note" className={`text-[12px] leading-5 text-[#8B93A1] ${className}`}>{WHO[need]}</p>;
}
