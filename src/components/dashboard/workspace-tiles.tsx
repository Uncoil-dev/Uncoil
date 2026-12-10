import Link from "next/link";
import type { ReactNode } from "react";

const label = "font-mono text-[10px] uppercase tracking-[0.16em]";
const tile = "flex min-h-[148px] flex-col justify-between border border-[#262C35] bg-[#111418] p-5 transition-colors hover:border-[#F4D44D]";
const yellowButton = "inline-flex items-center justify-center bg-[#F4D44D] px-4 py-3 font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-[#0B0D10] shadow-[3px_3px_0_#8a7620] hover:bg-[#ffe066]";

export function badgeLetter(name: string): string {
  return name.trim().charAt(0).toUpperCase() || "?";
}

export function planLabel(tier: string | undefined): string {
  return tier ? tier.charAt(0).toUpperCase() + tier.slice(1) : "Free";
}

function Badge({ name, active }: { name: string; active?: boolean }) {
  return <span aria-hidden className={`flex size-10 shrink-0 items-center justify-center font-mono text-[15px] font-semibold ${active ? "bg-[#F4D44D] text-[#0B0D10]" : "bg-[#E6E9EE] text-[#0B0D10]"}`}>{badgeLetter(name)}</span>;
}

export function WorkspaceHeader({ name, line, projects, people, plan, action }: { name: string; line: string; projects: number | string; people: number | string; plan: string; action: ReactNode }) {
  const counters: [string, number | string][] = [["Projects", projects], ["People", people], ["Plan", plan]];
  return <section className="flex flex-col gap-8 border border-[#262C35] bg-[#0E1115] p-6 shadow-[4px_4px_0_#1F242C] md:flex-row md:items-end md:justify-between">
    <div className="min-w-0"><p className={`${label} text-[#6B7380]`}>Workspace</p><h1 className="mt-3 break-words font-pixel text-[48px] leading-none tracking-[-0.04em] text-[#E6E9EE]">{name}</h1><p className="mt-4 text-[13px] text-[#8B93A1]">{line}</p></div>
    <div className="flex flex-wrap items-end gap-x-8 gap-y-4">{counters.map(([k, v]) => <div key={k}><p className={`${label} text-[#6B7380]`}>{k}</p><p className="mt-1 font-pixel text-[28px] leading-none text-[#E6E9EE]">{v}</p></div>)}{action}</div>
  </section>;
}

export function NewProjectButton() {
  return <Link href="/onboarding/project" className={yellowButton}>New project</Link>;
}

export function ProjectTile({ name, plan, href }: { name: string; plan?: string; href: string }) {
  return <Link href={href} className={tile}><span className="flex items-center gap-3"><Badge name={name} active /><span className="min-w-0"><strong className="block truncate font-mono text-[13px] font-medium text-[#E6E9EE]">{name}</strong><small className={`${label} text-[#6B7380]`}>{planLabel(plan)}</small></span></span><span className={`${label} text-[#F4D44D]`}>Open dashboard →</span></Link>;
}

export function NewProjectTile() {
  return <Link href="/onboarding/project" className={`${tile} items-center justify-center border-[#3a414c] text-center`}><span className="font-mono text-[18px] text-[#8B93A1]">+</span><span className="mt-2 font-mono text-[12px] text-[#E6E9EE]">New project</span><span className="mt-1 text-[11px] text-[#6B7380]">One per app or agent</span></Link>;
}

export function WorkspaceTile({ name, active, onSelect }: { name: string; active?: boolean; onSelect: () => void }) {
  return <button type="button" onClick={onSelect} className={`${tile} text-left ${active ? "border-[#F4D44D]" : ""}`}><span className="flex items-center gap-3"><Badge name={name} active={active} /><strong className="min-w-0 truncate font-mono text-[13px] font-medium text-[#E6E9EE]">{name}</strong></span><span className={`${label} ${active ? "text-[#F4D44D]" : "text-[#8B93A1]"}`}>{active ? "Active workspace" : "Open workspace →"}</span></button>;
}
