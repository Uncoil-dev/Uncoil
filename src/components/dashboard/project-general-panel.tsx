"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useMutation } from "convex/react";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { RoleNote, useProjectAccess } from "@/components/dashboard/project-access";
import { SettingsBlock, SettingsRow, settingsButton, settingsField, settingsPrimary } from "@/components/dashboard/settings/settings-ui";
import { cleanError } from "@/components/dashboard/settings-kit";
import { settingsHref } from "@/lib/settings-pages";

const shortId = (id: string) => (id.length > 18 ? `${id.slice(0, 8)}…${id.slice(-6)}` : id);

/** The project's name, id, age and who can open it. */
export function ProjectGeneral({ projectId, project, workspace }: {
  projectId: string;
  project: { name: string; createdAt?: string | number };
  /** Name of the team workspace the project is in, or null for a personal project. */
  workspace: string | null;
}) {
  const updateProject = useMutation(api.projects.updateProject);
  const { canAdmin, known } = useProjectAccess(projectId);
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ text: string; bad?: boolean } | null>(null);
  const [copied, setCopied] = useState(false);
  const name = draft ?? project.name;

  async function save(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setNotice(null);
    try {
      await updateProject({ projectId: projectId as Id<"projects">, name: name.trim() });
      setDraft(null);
      setNotice({ text: "Saved" });
    } catch (error) {
      setNotice({ text: cleanError(error, "Could not save the name. Try again."), bad: true });
    } finally {
      setSaving(false);
    }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(projectId);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }

  return (
    <SettingsBlock title="Project">
      <SettingsRow name={<label htmlFor="project-name">Name</label>} text={notice ? <span role={notice.bad ? "alert" : "status"} className={notice.bad ? "text-[#FF8A8A]" : undefined}>{notice.text}</span> : known && !canAdmin ? <RoleNote need="admin" /> : undefined}>
        <form onSubmit={(event) => void save(event)} className="flex min-w-0 flex-1 gap-2">
          <input id="project-name" value={name} readOnly={!canAdmin} maxLength={100} onChange={(event) => { setDraft(event.target.value); setNotice(null); }} className={`${settingsField} w-64 flex-1`} />
          {canAdmin ? <button type="submit" disabled={saving || !name.trim() || name.trim() === project.name} className={settingsPrimary}>{saving ? "Saving…" : "Save"}</button> : null}
        </form>
      </SettingsRow>
      <SettingsRow name="Project ID" text="For the SDK and the API.">
        <code title={projectId} className="font-mono text-[12.5px] text-[#C9CED6]">{shortId(projectId)}</code>
        <button type="button" onClick={() => void copy()} className={settingsButton}>{copied ? "Copied" : "Copy"}</button>
      </SettingsRow>
      {project.createdAt ? <SettingsRow name="Created"><span className="font-mono text-[12.5px] text-[#C9CED6]">{new Date(project.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}</span></SettingsRow> : null}
      <SettingsRow name="Who can open it" text={workspace ? `Everyone in ${workspace}.` : "Only you."}>
        <Link href={settingsHref(projectId, "members")} className={settingsButton}>{workspace ? "See members" : "Share it"}</Link>
      </SettingsRow>
    </SettingsBlock>
  );
}
