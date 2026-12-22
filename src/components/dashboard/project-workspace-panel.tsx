"use client";

import Link from "next/link";
import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { authClient } from "@/lib/auth-client";
import { workspaceSlug } from "@/lib/workspace-slug";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { MemberRow, runTeamCall } from "./project-members";
import { Button, Notice, card, cleanError, eyebrow, field } from "./settings-kit";

const body = "max-w-2xl text-[13px] leading-6 text-[#8B93A1]";

/** The Members tab of a project's settings: where its people are managed, or the way to share a personal project. */
export function ProjectWorkspacePanel({ projectId, projectName, inWorkspace }: { projectId: string; projectName: string; inWorkspace: boolean }) {
  const id = projectId as Id<"projects">;
  const targets = useQuery(api.projectMoves.targets, inWorkspace ? "skip" : { projectId: id });
  const [picked, setPicked] = useState<{ organizationId: string; name: string } | null>(null);
  const [movedTo, setMovedTo] = useState("");

  if (inWorkspace) return <div className="settings-embed mt-5 space-y-4">
    {movedTo ? <Notice text={`Moved. Everyone in ${movedTo} can open ${projectName} now.`} /> : null}
    <p className={body}>Everyone in this project&apos;s workspace can open it. Invite people and manage roles in <Link className="text-[#E6E9EE] underline underline-offset-4 hover:text-[#F4D44D]" href="/dashboard/organization-settings">workspace settings</Link>.</p>
  </div>;
  if (!targets) return <p className={`mt-5 ${body}`}>{targets === undefined ? "Loading…" : "Only this project's owner can open it."}</p>;

  return <div className="settings-embed mt-5 space-y-5">
    <p className={body}>This is a personal project, so only you can open it. To share it, move it into a workspace. You can pick any workspace where you are an owner or admin.</p>
    {targets.length ? <div role="group" aria-label="Workspace to move to" className="flex flex-wrap gap-2">
      {targets.map((target) => <button key={target.organizationId} type="button" aria-pressed={picked?.organizationId === target.organizationId} onClick={() => setPicked(target)} className={`border px-4 py-3 text-left font-mono text-[12px] text-[#E6E9EE] transition-colors hover:border-[#F4D44D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4D44D] ${picked?.organizationId === target.organizationId ? "border-[#F4D44D]" : "border-[#262C35]"}`}>{target.name}</button>)}
    </div> : <NewWorkspace onCreated={setPicked} />}
    {picked ? <MoveReview key={picked.organizationId} projectId={id} projectName={projectName} target={picked} onCancel={() => setPicked(null)} onMoved={() => setMovedTo(picked.name)} /> : null}
  </div>;
}

function NewWorkspace({ onCreated }: { onCreated: (workspace: { organizationId: string; name: string }) => void }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  async function create() {
    const trimmed = name.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    const result = await runTeamCall(() => authClient.organization.create({ name: trimmed, slug: workspaceSlug(trimmed) }), "Could not create the workspace.");
    setBusy(false);
    if (!result.data) return setProblem(result.error ?? "Could not create the workspace.");
    onCreated({ organizationId: result.data.id, name: trimmed });
  }

  return <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); void create(); }}>
    <p className={body}>You don&apos;t run a workspace yet. Create one here, then check the move before it happens.</p>
    <div className="flex flex-wrap gap-2">
      <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Workspace name" aria-label="Workspace name" className={`${field} h-9 !w-60 !py-0`} />
      <Button type="submit" tone="primary" disabled={busy || !name.trim()} className="h-9">{busy ? "Creating…" : "Create workspace"}</Button>
    </div>
    <Notice text={problem} bad />
  </form>;
}

/** What changes and who gains access, shown before the move. */
export function MoveReview({ projectId, projectName, target, onCancel, onMoved }: { projectId: Id<"projects">; projectName: string; target: { organizationId: string; name: string }; onCancel: () => void; onMoved: () => void }) {
  const review = useQuery(api.projectMoves.review, { projectId, organizationId: target.organizationId });
  const moveProject = useMutation(api.projectMoves.move);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  async function move() {
    setBusy(true);
    setProblem("");
    try {
      await moveProject({ projectId, organizationId: target.organizationId });
      onMoved();
    } catch (error) {
      setProblem(cleanError(error, "The project could not be moved. Try again."));
      setBusy(false);
      return;
    }
    // Follow the project into its workspace. It has already moved, so a failure here only leaves the old workspace selected.
    await runTeamCall(() => authClient.organization.setActive({ organizationId: target.organizationId }), "");
  }

  if (!review) return <p className={body}>{review === undefined ? "Checking who is in the workspace…" : "You need to be an owner or admin of that workspace."}</p>;
  const { people } = review;
  const count = `${people.length}${review.more ? "+" : ""}`;

  return <section aria-label={`Move ${projectName} to ${target.name}`} className={`${card} p-5`}>
    <h3 className="font-mono text-[14px] text-[#E6E9EE]">Move {projectName} to {target.name}</h3>
    <p className={`mt-5 ${eyebrow}`}>Who gets access</p>
    {people.length ? <>
      <p className={`mt-2 ${body}`}>{people.length === 1 ? "This person" : `These ${count} people`} will see everything in the project, including runs and notes already saved:</p>
      <div className="mt-3 max-h-72 divide-y divide-[#262C35] overflow-y-auto border border-[#262C35]">{people.map((person) => <MemberRow key={person.userId} name={person.name || person.email} email={person.email} role={person.role} />)}</div>
    </> : <p className={`mt-2 ${body}`}>Nobody else is in {target.name} yet.</p>}
    <p className={`mt-3 ${body}`}>Anyone who joins {target.name} later gets access too.</p>
    <p className={`mt-5 ${eyebrow}`}>What to know</p>
    <ul className={`mt-2 list-disc space-y-1 pl-5 ${body}`}>
      <li>Your agents keep working. The API key, alerts and shared links stay the same.</li>
      <li>The project still uses your plan and counts toward your limits.</li>
      <li>Owners and admins of {target.name} can change its settings, replace the API key or delete it.</li>
      <li>If you leave {target.name}, the project stays there and you lose access.</li>
      <li className="text-[#E6E9EE]">You can&apos;t move it back.</li>
    </ul>
    {review.nameTaken ? <div className="mt-4"><Notice text={`${target.name} already has a project called "${projectName}". Rename this one under General first.`} bad /></div> : null}
    {problem ? <div className="mt-4"><Notice text={problem} bad /></div> : null}
    <div className="mt-5 flex flex-wrap gap-2">
      <Button tone="primary" disabled={busy || review.nameTaken} onClick={() => void move()}>{busy ? "Moving…" : `Move to ${target.name}`}</Button>
      <Button disabled={busy} onClick={onCancel}>Cancel</Button>
    </div>
  </section>;
}
