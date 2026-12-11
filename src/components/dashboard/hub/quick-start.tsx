"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

export const CONNECT_PROMPT = "Connect this agent to Uncoil using uncoil.dev/connect.md";

type HubProject = { _id: string; name: string };

/** First project (in list order) whose run count is known to be zero; null while unknown or once every project has runs. */
export function pickEmptyProject(projects: HubProject[], totals: Record<string, number | undefined>) {
  return projects.find((project) => totals[project._id] === 0) ?? null;
}

/** Quick start is only shown while a project has not received its first run. */
export function QuickStart({ projects }: { projects: HubProject[] }) {
  const [totals, setTotals] = useState<Record<string, number | undefined>>({});
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const to = Date.now();
    for (const project of projects) {
      fetch(`/api/projects/${encodeURIComponent(project._id)}/traces?pageSize=1&from=${to - 90 * 86_400_000}&to=${to}`, { cache: "no-store", signal: controller.signal })
        .then((response) => (response.ok ? response.json() : null))
        .then((body: { total?: number } | null) => {
          if (body && typeof body.total === "number") setTotals((current) => ({ ...current, [project._id]: body.total }));
        })
        .catch(() => {});
    }
    return () => controller.abort();
  }, [projects]);

  const target = pickEmptyProject(projects, totals);
  if (!target) return null;

  const copy = () => {
    navigator.clipboard?.writeText(CONNECT_PROMPT).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }).catch(() => {});
  };

  return (
    <section aria-labelledby="quick-start-label" className="border border-[#1F242C] bg-[#0E1115] p-5 text-[#E6E9EE]">
      <h2 id="quick-start-label" className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#8B93A1]">Quick start</h2>
      <p className="mt-3 text-[15px] text-[#E6E9EE]">
        Send your first run{projects.length > 1 ? ` to ${target.name}` : ""}. Paste this into Claude Code, Codex or Cursor:
      </p>
      <div className="mt-3 flex items-stretch border border-[#262C35] bg-[#0B0D10]">
        <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap px-3 py-2.5 font-mono text-[12px] text-[#E6E9EE]">{CONNECT_PROMPT}</code>
        <button type="button" onClick={copy} className="shrink-0 border-l border-[#262C35] bg-[#f4d44d] px-4 font-mono text-[11px] uppercase tracking-[0.08em] text-[#090909] hover:bg-[#fff4b5]">
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <p className="mt-3 text-[13px] text-[#8B93A1]">
        Your agent signs you in through the browser and sends a test run. It shows up here within a minute.{" "}
        <Link href={`/dashboard/${target._id}/quickstart`} className="text-[#8AB4FF] hover:underline">Set it up by hand instead</Link>
      </p>
    </section>
  );
}
