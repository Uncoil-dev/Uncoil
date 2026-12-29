"use client";

import Link from "next/link";
import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { authClient } from "@/lib/auth-client";
import { workspaceSlug } from "@/lib/workspace-slug";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { MemberRow, runTeamCall } from "./project-members";
import { SettingsBlock } from "./settings/settings-ui";
import { Button, Notice, card, cleanError, eyebrow, field } from "./settings-kit";

const body = "max-w-2xl text-[13px] leading-6 text-[#8B93A1]";

/** The Members tab of a project's settings: where its people are managed, or the way to share a personal project. */
export function ProjectWorkspacePanel({ projectId, projectName, workspaceId }: { projectId: string; projectName: string; workspaceId: string | null }) {
  const id = projectId as Id<"projects">;
  const targets = useQuery(api.projectMoves.targets, workspaceId ? "skip" : { projectId: id });
  const { data: active } = authClient.useActiveOrganization();
  const [pickedId, setPickedId] = useState<string | null>(null);

  if (workspaceId) return <SettingsBlock title="Who can open this project"><div className="p-4">
    <p className={body}>Everyone in {active?.id === workspaceId ? <strong className="text-[#E6E9EE]">{active.name}</strong> : "this project's workspace"} can open this project. Invite people and manage roles in <Link className="text-[#E6E9EE] underline underline-offset-4 hover:text-[#F4D44D]" href="/dashboard/organization-settings">Members of that workspace</Link>.</p>
  </div></SettingsBlock>;
  if (!targets) return <p className={body}>{targets === undefined ? "Loading…" : "Only this project's owner can open it."}</p>;

  // With one workspace there is nothing to pick, so its review opens right away, also after creating the first one.
  const picked = targets.length === 1 ? targets[0] : targets.find((target) => target.organizationId === pickedId);

  return <SettingsBlock title="Who can open this project"><div className="space-y-5 p-4">
    <p className={body}>This is a personal project, so only you can open it. To share it, move it into a workspace where you are an owner or admin.</p>
    {targets.length > 1 ? <div role="group" aria-label="Workspace to move to" className="flex flex-wrap gap-2">
      {targets.map((target) => <button key={target.organizationId} type="button" aria-pressed={pickedId === target.organizationId} onClick={() => setPickedId(target.organizationId)} className={`border px-4 py-3 text-left font-mono text-[12px] text-[#E6E9EE] transition-colors hover:border-[#F4D44D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4D44D] ${pickedId === target.organizationId ? "border-[#F4D44D]" : "border-[#262C35]"}`}>{target.name}</button>)}
    </div> : targets.length === 0 ? <NewWorkspace /> : null}
    {picked ? <MoveReview key={picked.organizationId} projectId={id} projectName={projectName} target={picked} /> : null}
  </div></SettingsBlock>;
}

function NewWorkspace() {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  async function create() {
    const trimmed = name.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    const result = await runTeamCall(() => authClient.organization.create({ name: trimmed, slug: workspaceSlug(trimmed) }), "Could not create the workspace.");
    // On success the new workspace shows up in the list above and replaces this form.
    if (!result.error) return;
    setBusy(false);
    setProblem(result.error);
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
export function MoveReview({ projectId, projectName, target }: { projectId: Id<"projects">; projectName: string; target: { organizationId: string; name: string } }) {
  const review = useQuery(api.projectMoves.review, { projectId, organizationId: target.organizationId });
  const moveProject = useMutation(api.projectMoves.move);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  async function move() {
    setBusy(true);
    setProblem("");
    try {
      await moveProject({ projectId, organizationId: target.organizationId });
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
      <div className="mt-3 max-h-72 divide-y divide-[#262C35] overflow-y-auto border border-[#262C35]">{people.map((person) => <MemberRow key={person.userId} id={person.userId} name={person.name || person.email} email={person.email} role={person.role} />)}</div>
    </> : <p className={`mt-2 ${body}`}>Nobody else is in {target.name} yet.</p>}
    <p className={`mt-3 ${body}`}>Anyone who joins {target.name} later gets access too.</p>
    <p className={`mt-5 ${eyebrow}`}>What to know</p>
    <ul className={`mt-2 list-disc space-y-1 pl-5 ${body}`}>
      <li>Your agents keep working. The API key, alerts and shared links stay the same.</li>
      <li>{review.covered ? `The project moves to the plan of the person who created ${target.name}. Its spans count toward that plan, no longer toward yours.` : "The project still uses your plan and counts toward your limits."}</li>
      <li>AI features in the project use the AI keys you saved in it, for teammates too. Nobody can read the keys.</li>
      <li>Owners and admins of {target.name} can change its settings, replace the API key or delete it. Developers can change prompts and alerts, and make public links to runs.</li>
      <li>If you leave {target.name}, the project stays there. You can&apos;t open or delete it then{review.covered ? "." : `, but it still uses your plan and counts toward your limits until an owner or admin of ${target.name} deletes it.`}</li>
      <li className="text-[#E6E9EE]">You can&apos;t move it back.</li>
    </ul>
    {review.nameTaken ? <div className="mt-4"><Notice text={`${target.name} already has a project called "${projectName}". Rename this one under General first.`} bad /></div> : null}
    {review.paysForChecks ? <div className="mt-4"><Notice text={`Stop this project's extra monthly AI checks under Billing and usage first. They are charged to your card, and other admins of ${target.name} could change them after the move.`} bad /></div> : null}
    {review.limitProblem ? <div className="mt-4"><Notice text={review.limitProblem} bad /></div> : null}
    {problem ? <div className="mt-4"><Notice text={problem} bad /></div> : null}
    <Button tone="primary" className="mt-5" disabled={busy || review.nameTaken || review.paysForChecks || Boolean(review.limitProblem)} onClick={() => void move()}>{busy ? "Moving…" : `Move to ${target.name}`}</Button>
  </section>;
}
