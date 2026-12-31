"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery } from "convex/react";
import { ArrowRight } from "lucide-react";
import { api } from "convex/_generated/api";
import { ProjectNameField, SETUP_FIELD, STARTER_PROJECT_NAME } from "@/components/onboarding/project-name-field";
import { ActionBar, ActionLink, SETUP_BOX, SETUP_LINK, SetupFrame, SetupHeading } from "@/components/onboarding/setup-frame";
import { useConvexAuthReadiness } from "@/hooks/use-convex-auth-readiness";
import { siteHref } from "@/lib/app-links";
import type { KeptRun } from "@/lib/kept-run";
import { heldKeptRun, holdKeptRun, KEEP_ARRIVING, KEEP_PATH, receiveKeptRun } from "@/lib/kept-run-handoff";
import { dropKeptRun } from "@/lib/kept-run-storage";
import { projectCreateError, projectNameError } from "@/lib/project-errors";

const NEW_PROJECT = "new";
const CHECKER = "/tools/agent-log-checker";
const ARRIVAL_WAIT_MS = 5_000;
const BACK = encodeURIComponent(KEEP_PATH);

/** Saves a run that someone chose to keep in the log checker. Until they press save, it is only in their browser. */
export function KeepRunStep() {
  const router = useRouter();
  const auth = useConvexAuthReadiness();
  const signedIn = auth.status === "authenticated";
  const projects = useQuery(api.projects.getProjectsByUserOrOrg, signedIn ? {} : "skip");
  const createProject = useMutation(api.projects.createProject);
  // Undefined while the run is still on its way here.
  const [run, setRun] = useState<KeptRun | null | undefined>(undefined);
  const [choice, setChoice] = useState<string | null>(null);
  const [name, setName] = useState(STARTER_PROJECT_NAME);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  // Set when the run was saved, but without some of its steps.
  const [partly, setPartly] = useState<{ href: string; missing: number } | null>(null);

  useEffect(() => {
    const arriving = window.location.hash === KEEP_ARRIVING;
    const timer = window.setTimeout(() => setRun((current) => current ?? heldKeptRun()), arriving ? ARRIVAL_WAIT_MS : 0);
    if (!arriving) return () => window.clearTimeout(timer);
    const stop = receiveKeptRun(new URL(siteHref("/"), window.location.href).origin, (next) => {
      holdKeptRun(next);
      setRun(next);
      // Coming back to this page must not ask for the run again.
      window.history.replaceState(null, "", KEEP_PATH);
    });
    return () => { window.clearTimeout(timer); stop(); };
  }, []);

  // The new project's key is not kept here: connecting an agent later makes its own.
  const selected = choice ?? (projects?.length ? String(projects[0]._id) : NEW_PROJECT);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!run || saving) return;
    const problem = selected === NEW_PROJECT ? projectNameError(name) : "";
    if (problem) return setError(problem);
    setSaving(true);
    setError("");
    let projectId: string = projects?.find((project) => project._id === selected)?._id ?? "";
    try {
      if (selected === NEW_PROJECT) {
        const created = await createProject({ name: name.trim() });
        projectId = created.projectId;
        // When saving fails after this, the next try goes to the project that now exists.
        setChoice(projectId);
      } else if (!projectId) {
        setError("Pick a project first.");
        return setSaving(false);
      }
    } catch (reason) {
      setError(projectCreateError(reason).message);
      return setSaving(false);
    }
    const answer = await fetch(`/api/projects/${projectId}/kept-runs`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(run) })
      .then(async (response) => ({ ok: response.ok, body: (await response.json()) as { error?: string; notSaved?: number } }))
      .catch(() => ({ ok: false, body: { error: "The run could not be saved. Check your connection and try again.", notSaved: 0 } }));
    if (!answer.ok) {
      setError(answer.body.error ?? "The run could not be saved. Try again in a moment.");
      return setSaving(false);
    }
    dropKeptRun();
    window.localStorage.setItem("uncoil.lastProjectId", projectId);
    const href = `/dashboard/${projectId}/runs/${run.id}`;
    if (answer.body.notSaved) return setPartly({ href, missing: answer.body.notSaved });
    router.push(href);
  }

  const failed = run?.steps.findIndex((step) => step.failed) ?? -1;
  let body: ReactNode;
  if (run === undefined || auth.status === "loading") {
    body = <p role="status" className="mt-6 text-[16px] leading-6 text-[#ECEAE3]/70">Getting your run...</p>;
  } else if (partly) {
    body = (
      <div className={`${SETUP_BOX} mt-[22px]`}>
        <p role="status" className="px-6 py-6 text-[16px] leading-6">Your run is saved, but {partly.missing === 1 ? "1 step" : `${partly.missing} steps`} could not be stored and {partly.missing === 1 ? "is" : "are"} missing from it.</p>
        <ActionLink href={partly.href} title="Open the run" icon={<ArrowRight />} />
      </div>
    );
  } else if (run === null) {
    body = (
      <div className={`${SETUP_BOX} mt-[22px]`}>
        <p className="px-6 py-6 text-[16px] leading-6">There is no run waiting here. Runs wait in the browser you checked the log in, for one day.</p>
        <ActionLink href={siteHref(CHECKER)} title="Check a log" icon={<ArrowRight />} />
      </div>
    );
  } else {
    const summary = (
      <div className="border-b-2 border-[#ECEAE3]/25 px-6 py-5">
        <p className="text-[18px] leading-6 [overflow-wrap:anywhere]">{failed >= 0 ? `Step ${failed + 1}, ${run.steps[failed].name}, failed` : "No step failed"}</p>
        {failed >= 0 && run.steps[failed].error ? <p className="mt-2 line-clamp-3 font-mono text-[13px] leading-5 text-[#ECEAE3]/70 [overflow-wrap:anywhere]">{run.steps[failed].error}</p> : null}
        <p className="mt-3 text-[14px] leading-5 text-[#ECEAE3]/70">{run.steps.length === 1 ? "1 step" : `${run.steps.length} steps`}{run.hidden ? `, ${run.hidden} ${run.hidden === 1 ? "secret or personal detail" : "secrets or personal details"} hidden` : ""}. Not sent yet.</p>
      </div>
    );
    body = signedIn ? (
      <form onSubmit={save} className={`${SETUP_BOX} mt-[22px]`}>
        {summary}
        <div className="px-6 pb-4 pt-5">
          {projects?.length ? (
            <label className="mb-5 block font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-[#ECEAE3]/70">
              Save it to
              <select value={selected} onChange={(event) => { setChoice(event.target.value); setError(""); }} disabled={saving} className={`mt-3 h-[52px] text-[16px] normal-case tracking-normal ${SETUP_FIELD}`}>
                {projects.map((project) => <option key={project._id} value={project._id}>{project.name}</option>)}
                <option value={NEW_PROJECT}>A new project</option>
              </select>
            </label>
          ) : null}
          {selected === NEW_PROJECT ? <ProjectNameField value={name} onChange={setName} disabled={saving} error={error} /> : error ? <p role="alert" className="text-[14px] leading-5 text-[#FF8A8A]">{error}</p> : null}
        </div>
        <ActionBar type="submit" disabled={saving || projects === undefined} title={saving ? "Saving..." : "Save this run"} icon={<ArrowRight />} />
      </form>
    ) : (
      <>
        <div className={`${SETUP_BOX} mt-[22px]`}>
          {summary}
          <ActionLink href={`/sign-up?redirect_url=${BACK}`} title="Create a free account" icon={<ArrowRight />} />
        </div>
        <p className="mt-2"><Link href={`/sign-in?redirect_url=${BACK}`} className={`${SETUP_LINK} underline underline-offset-4`}>I have an account</Link></p>
      </>
    );
  }

  const line = partly ? "Saved." : !run ? "From a log you checked." : signedIn ? "It is sent when you press save." : "Your run waits in this browser while you sign in.";
  return (
    <SetupFrame exit={run && !partly ? <button type="button" onClick={() => { dropKeptRun(); setRun(null); }} className={SETUP_LINK}>Throw it away</button> : null}>
      <div className="@container max-w-[560px]">
        <SetupHeading title="Keep this run" line={line} />
        {body}
      </div>
    </SetupFrame>
  );
}
