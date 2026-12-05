"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { AlertHistory } from "./alert-history";
import { AlertsWorkspace } from "./alerts-workspace";
import { BudgetsPanel } from "./budgets-panel";
import { WeeklySummaryPanel } from "./weekly-summary-panel";

const SECTIONS = [
  { id: "rules", label: "Alert rules" },
  { id: "history", label: "History" },
  { id: "budgets", label: "Cost budgets" },
  { id: "weekly", label: "Weekly summary" },
] as const;
type Section = (typeof SECTIONS)[number]["id"];

export function AlertsSections({ projectId, startCreating = false }: { projectId: string; startCreating?: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const requested = searchParams.get("section");
  const section: Section = SECTIONS.find((item) => item.id === requested)?.id ?? "rules";
  // Keep the chosen section in the URL so reloads and shared links land on it, without adding history entries.
  const setSection = (next: Section) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set("section", next);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  };
  return (
    <div className="flex min-h-svh flex-col bg-[#0B0D10]">
      <nav aria-label="Alerts sections" className="flex gap-1 overflow-x-auto border-b border-[#1F242C] px-4 pt-2 font-mono text-[11px] uppercase tracking-[0.12em]">
        {SECTIONS.map((item) => (
          <button key={item.id} type="button" aria-current={section === item.id ? "page" : undefined} onClick={() => setSection(item.id)} className={`-mb-px shrink-0 whitespace-nowrap border-b-2 px-3 py-2.5 ${section === item.id ? "border-[#F4D44D] text-[#F4D44D]" : "border-transparent text-[#8B93A1] hover:text-[#E6E9EE]"}`}>{item.label}</button>
        ))}
      </nav>
      {section === "rules" ? <AlertsWorkspace projectId={projectId} startCreating={startCreating} /> : section === "history" ? <AlertHistory projectId={projectId} /> : section === "budgets" ? <BudgetsPanel projectId={projectId} /> : <WeeklySummaryPanel projectId={projectId} />}
    </div>
  );
}
