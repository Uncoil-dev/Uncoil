"use client";

import { useEffect, useState } from "react";
import { useQuery } from "convex/react";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { DEMO_PROJECT_ID } from "@/lib/demo/demo-config";

type Works = { chat: boolean; judges: boolean };
const NOTHING: Works = { chat: false, judges: false };
const KEEP_MS = 60_000;
let last: { at: number; answer: Promise<Works> } | null = null;

function askServer(): Promise<Works> {
  if (last && Date.now() - last.at < KEEP_MS) return last.answer;
  const answer = fetch("/api/hosted-ai", { cache: "no-store" }).then((response) => (response.ok ? response.json() as Promise<Works> : NOTHING)).catch(() => NOTHING);
  last = { at: Date.now(), answer };
  return answer;
}

/** Whether Uncoil's own AI gives answers right now. Undefined until the server has said so. Asked again when the project changes. */
export function useHostedAiWorks(projectId?: string | null) {
  const [works, setWorks] = useState<Works>();
  useEffect(() => {
    if (projectId === DEMO_PROJECT_ID) return;
    let live = true;
    void askServer().then((answer) => { if (live) setWorks(answer); });
    return () => { live = false; };
  }, [projectId]);
  return works;
}

/**
 * Whether AI can answer in a project: on its own AI key, or on Uncoil's while that works. Offer it only when true.
 * `judges` is for grading and test runs, which can be down while chats and explanations still answer.
 */
export function useAiAnswers(projectId?: string | null, kind: keyof Works = "chat") {
  const works = useHostedAiWorks(projectId);
  const state = useQuery(api.aiChecks.hostedAi, projectId && projectId !== DEMO_PROJECT_ID ? { projectId: projectId as Id<"projects"> } : "skip");
  return Boolean(state?.ownCompany || works?.[kind]);
}
