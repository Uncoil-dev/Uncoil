"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Download, Trash2 } from "lucide-react";
import { settingsHref } from "@/lib/settings-pages";
import { deleteProjectCompletely } from "@/lib/delete-project";
import { DeletePlanNotice } from "./delete-plan-notice";
import { EraseSubjectPanel } from "./erase-subject-panel";
import { RoleNote, useProjectAccess } from "@/components/dashboard/project-access";
import { SettingsBlock, SettingsRow, settingsButton } from "@/components/dashboard/settings/settings-ui";

const label = "grid gap-1.5 text-[11px] text-[#8B93A1]";
const field =
  "w-full border border-[#262C35] bg-[#0B0D10] px-3 py-2 font-mono text-[12px] text-[#E6E9EE] outline-none focus:border-[#F4D44D]";

/** Download everything, or delete the data of one person. Both are for admins only. */
export function ProjectDataControls({ projectId }: { projectId: string }) {
  const { canAdmin, known } = useProjectAccess(projectId);
  if (!canAdmin) return known ? <RoleNote need="admin" /> : null;
  return (
    <>
      <SettingsBlock title="Get it out or remove it">
        <SettingsRow
          name="Download everything"
          text="One file with every trace and step, scores, alerts, comments, prompts, datasets and settings. Your API key, billing details and webhook addresses are left out. Big projects can take a minute to prepare."
        >
          <a href={`/api/projects/${encodeURIComponent(projectId)}/export`} download className={settingsButton}>
            <Download className="size-3.5" />
            Download all data (JSON)
          </a>
        </SettingsRow>
        <SettingsRow name="Delete the whole project" text="It is at the bottom of General.">
          <Link href={settingsHref(projectId, "general")} className={settingsButton}>Open General</Link>
        </SettingsRow>
      </SettingsBlock>
      <EraseSubjectPanel projectId={projectId} />
    </>
  );
}

/** Removes the whole project after its name and DELETE are typed. */
export function DeleteProject({ projectId, projectName }: { projectId: string; projectName: string }) {
  const router = useRouter();
  const { canAdmin, known } = useProjectAccess(projectId);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [word, setWord] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const confirmed = name === projectName && word === "DELETE";

  async function deleteProject() {
    if (!confirmed || busy) return;
    setBusy(true);
    setError("");
    try {
      await deleteProjectCompletely(projectId, name, word);
      try {
        if (window.localStorage.getItem("uncoil.lastProjectId") === projectId) window.localStorage.removeItem("uncoil.lastProjectId");
      } catch {}
      router.replace("/dashboard");
    } catch (err) {
      setError(err instanceof Error ? err.message : "The project could not be deleted.");
      setBusy(false);
    }
  }

  if (!canAdmin) return known ? <SettingsBlock title="Delete this project"><SettingsRow name={<RoleNote need="admin" />} /></SettingsBlock> : null;

  return (
    <SettingsBlock title="Delete this project" tone="danger">
      <div className="p-4">
        <p className="max-w-xl text-[13px] leading-5 text-[#8B93A1]">
          This permanently removes the project, all of its traces, alerts, comments, prompts, datasets and scores, and stops its API key from working.
          It cannot be undone. Download your data first if you might need it.
        </p>
        <DeletePlanNotice projectId={projectId} />
        {!open ? (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="mt-4 inline-flex items-center gap-2 !border-[#FF6B6B]/60 !bg-transparent px-3 h-8 text-[12.5px] !text-[#FF8A8A] hover:!bg-[#FF6B6B]/10"
          >
            <Trash2 className="size-3.5" />
            Delete this project…
          </button>
        ) : (
          <div className="mt-4 max-w-md">
            <label className={label}>
              <span>
                Type the project name <span className="font-mono text-[#E6E9EE]">{projectName}</span>
              </span>
              <input value={name} onChange={(event) => setName(event.target.value)} className={field} autoComplete="off" spellCheck={false} />
            </label>
            <label className={label}>
              <span>
                Then type <span className="font-mono text-[#E6E9EE]">DELETE</span>
              </span>
              <input value={word} onChange={(event) => setWord(event.target.value)} className={field} autoComplete="off" spellCheck={false} />
            </label>
            {error ? <p role="alert" className="mt-3 text-[12px] text-[#FF8A8A]">{error}</p> : null}
            <div className="flex gap-2">
              <button
                type="button"
                disabled={!confirmed || busy}
                onClick={() => void deleteProject()}
                className="mt-4 inline-flex items-center gap-2 !border-[#FF6B6B] !bg-[#FF6B6B] px-3 h-8 text-[12.5px] font-semibold !text-[#0B0D10] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Trash2 className="size-3.5" />
                {busy ? "Deleting…" : "Delete forever"}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => { setOpen(false); setName(""); setWord(""); setError(""); }}
                className="mt-4 !border-[#262C35] !bg-transparent px-3 h-8 text-[12.5px] !text-[#E6E9EE] hover:!bg-[#161A20]"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>
    </SettingsBlock>
  );
}
