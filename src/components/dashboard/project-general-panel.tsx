"use client";

import { useState } from "react";
import { effectiveRetentionDays } from "@/lib/retention";
import { RoleNote } from "@/components/dashboard/project-access";

export type ProjectFactsInput = {
  planTier?: string;
  retentionDays?: number;
  redactionEnabled?: boolean;
  redactionRules?: string[];
  apiKeyStatus?: string;
  apiKeyLast4?: string;
  createdAt?: string | number;
};

export type ProjectFact = { label: string; value: string; tab: string };

/** Facts shown under the project name; each one comes from the project record and links to the tab that edits it. */
export function projectFacts(project: ProjectFactsInput): ProjectFact[] {
  const days = effectiveRetentionDays(project.planTier, project.retentionDays);
  const rules = project.redactionRules?.length ?? 0;
  const redaction = project.redactionEnabled === false ? "Off" : rules ? `On · ${rules} ${rules === 1 ? "rule" : "rules"}` : "On";
  const facts: ProjectFact[] = [
    { label: "Keeps data", value: days === null ? "Plan default" : `${days} ${days === 1 ? "day" : "days"}`, tab: "Privacy" },
    { label: "Hides secrets", value: redaction, tab: "Privacy" },
  ];
  if (project.apiKeyLast4) facts.push({ label: "API key", value: `${project.apiKeyStatus ?? "active"} · …${project.apiKeyLast4}`, tab: "API Keys" });
  return facts;
}

const panel = "border border-[#262C35] bg-[#0E1115]";
const eyebrow = "font-mono text-[10px] uppercase tracking-[0.16em] text-[#6B7380]";
const input = "w-full border border-[#262C35] bg-[#0B0D10] px-3 py-2.5 font-mono text-[12px] text-[#E6E9EE] outline-none focus:border-[#F4D44D]";
// `!` because the settings stylesheet gives every bare button a white fill.
const yellowButton = "!m-0 h-8 rounded-md !border-[#F4D44D] !bg-[#F4D44D] !px-3 !py-0 text-xs font-medium !text-[#0B0D10] hover:!bg-[#FFF4B5] disabled:opacity-50";

export function ProjectGeneralPanel({ projectId, name, onName, onSave, saving, notice, facts, createdAt, onOpenTab, canRename = true }: {
  projectId: string;
  name: string;
  onName: (value: string) => void;
  onSave: () => void;
  saving: boolean;
  notice: string | null;
  facts: ProjectFact[];
  createdAt?: string;
  onOpenTab: (tab: string) => void;
  /** False for people the server would not let rename the project. */
  canRename?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(projectId);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }
  const initial = (name.trim()[0] ?? "?").toUpperCase();
  return (
    <div className="grid gap-4 text-[#E6E9EE]">
      <header className="border border-[#262C35] bg-[#0B0D10]">
        <div className="p-5 md:p-6">
          <p className={eyebrow}>Project</p>
          <div className="mt-3 flex min-w-0 items-center gap-4">
            <span aria-hidden="true" className="grid size-12 shrink-0 place-items-center bg-[#F4D44D] font-pixel text-2xl text-[#0B0D10] md:size-14">{initial}</span>
            <h2 className="!m-0 min-w-0 break-words font-pixel !text-3xl leading-none text-[#E6E9EE] md:!text-5xl">{name || "Untitled"}</h2>
          </div>
        </div>
        {facts.length ? (
          <dl className="m-0 grid grid-cols-1 gap-px border-t border-[#262C35] bg-[#262C35] sm:grid-cols-3">
            {facts.map((fact) => (
              <div key={fact.label} className="bg-[#0E1115] p-4">
                <dt className={eyebrow}>{fact.label}</dt>
                <dd className="m-0 mt-2 break-words font-mono text-[14px] text-[#E6E9EE]">{fact.value}</dd>
                <button type="button" onClick={() => onOpenTab(fact.tab)} className="!mt-3 !border-0 !bg-transparent !p-0 text-xs !text-[#F4D44D] hover:underline">Open {fact.tab} →</button>
              </div>
            ))}
          </dl>
        ) : null}
      </header>
      <div className="grid gap-4 md:grid-cols-2">
        <section aria-label="Project name" className={`${panel} p-5`}>
          <label className="grid gap-2"><span className={eyebrow}>Project name</span><input value={name} onChange={(event) => onName(event.target.value)} readOnly={!canRename} className={input} /></label>
          {!canRename ? <RoleNote need="admin" className="!mb-0 mt-3" /> : null}
          {canRename ? <div className="mt-4 flex flex-wrap items-center gap-3">
            <button type="button" disabled={saving} onClick={onSave} className={yellowButton}>{saving ? "Saving…" : "Save name"}</button>
            {notice ? <p role="status" className="m-0 font-mono text-[11px] text-[#8B93A1]">{notice}</p> : null}
          </div> : null}
        </section>
        <section aria-label="Project ID" className={`${panel} p-5`}>
          <span className={eyebrow}>Project ID · for the SDK and API</span>
          <div className="mt-2 flex gap-2">
            <input aria-label="Project ID" value={projectId} readOnly className={`${input} min-w-0 text-[#8B93A1]`} />
            <button type="button" onClick={() => void copy()} className="!m-0 shrink-0 rounded-md !border-[#262C35] !bg-transparent !px-3 !py-0 text-xs !text-[#C9CED6] hover:!border-[#4A5260] hover:!bg-transparent">{copied ? "Copied" : "Copy"}</button>
          </div>
          {createdAt ? <p className="m-0 mt-3 font-mono text-[11px] text-[#6B7380]">Created {createdAt}</p> : null}
        </section>
      </div>
    </div>
  );
}
