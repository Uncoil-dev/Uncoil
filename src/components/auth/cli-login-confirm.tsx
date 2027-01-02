"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { ArrowRight, Check } from "lucide-react";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { approvalErrorMessage, startingTerminalChoice, terminalLoginSummary } from "@/lib/cli-login-selection";
import { readSetupProject } from "@/lib/setup-project";
import { AuthFrame } from "@/components/auth/auth-frame";
import { useConvexAuthReadiness } from "@/hooks/use-convex-auth-readiness";

const NEW_PROJECT = "new";

/** What keeps a terminal sign-in safe, as the device login flow does it. */
export const TERMINAL_SAFETY = [
  { name: "Only your code", text: "The link only works for the code your terminal printed, and it runs out after 10 minutes." },
  { name: "Nothing until you choose", text: "No key is made until you press connect. Cancel and nothing changes." },
  { name: "Sealed for your terminal", text: "The new key is locked so only your terminal can open it, handed over once, then erased here." },
] as const;

/** The dark side: why it is safe to connect, in three plain rows. */
function SafetyPanel() {
  return (
    <div className="max-w-[560px] lg:pr-14">
      <h2 className="max-w-[14ch] text-balance font-pixel normal-case text-[clamp(2.4rem,4.2vw,4.5rem)] leading-[0.9] tracking-[-0.07em]">Only you can finish this.</h2>
      <p className="mt-5 max-w-md text-base leading-7 text-[#eceae3]/80">Your terminal asked for a key. This page decides where it goes. Here is what stops anyone else from using it.</p>
      <ul className="mt-8 grid gap-3">
        {TERMINAL_SAFETY.map((row) => (
          <li key={row.name} className="border-2 border-[#eceae3]/30 bg-[#090909] p-4">
            <span className="flex items-center gap-3 font-mono text-[12px] uppercase tracking-[0.14em] text-[#eceae3]">
              <Check className="size-4 text-[#f4d44d]" aria-hidden="true" />
              {row.name}
            </span>
            <span className="mt-2 block text-[15px] leading-6 text-[#eceae3]/70">{row.text}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The browser half of `npx "@uncoil.dev/sdk" login`: confirm the code, pick a project, send the key to the terminal. */
export function CliLoginConfirm() {
  const code = useSearchParams().get("code") ?? "";
  const auth = useConvexAuthReadiness();
  const signedIn = auth.status === "authenticated";
  const request = useQuery(api.deviceLogins.lookup, signedIn && code ? { userCode: code } : "skip");
  const projects = useQuery(api.projects.getProjectsByUserOrOrg, signedIn ? {} : "skip");
  const approve = useAction(api.deviceLogins.approve);
  const deny = useMutation(api.deviceLogins.deny);

  const [choice, setChoice] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [keyName, setKeyName] = useState("");
  const [phase, setPhase] = useState<"idle" | "working" | "approved" | "denied">("idle");
  const [message, setMessage] = useState("");
  const [connectedName, setConnectedName] = useState("");
  const [setupProjectId] = useState(() => readSetupProject());

  const here = `/cli/login?code=${encodeURIComponent(code)}`;
  const list = projects ?? [];
  const requestedName = request && request.state === "pending" ? request.newProjectName : null;
  // Only a project on this account that has no data yet, so a live project is never preselected.
  const waiting = list.find((project) => String(project._id) === setupProjectId && !project.apiKeyLastUsedAt && project.canAdmin !== false);
  // The server refuses a key for these, so they cannot be picked.
  const needAdmin = list.filter((project) => project.canAdmin === false);
  const selected = startingTerminalChoice(choice, requestedName, NEW_PROJECT, waiting ? String(waiting._id) : null);
  const selectedProject = list.find((project) => String(project._id) === selected);
  const defaultName = request && request.state === "pending" ? request.newProjectName ?? "My first project" : "My first project";

  const summary = terminalLoginSummary(
    selected === null
      ? { kind: "none" }
      : selected === NEW_PROJECT
        ? { kind: "new", name: newName.trim() || defaultName }
        : { kind: "existing", name: selectedProject?.name ?? "this project" },
  );

  async function confirm() {
    if (!selected) return;
    setPhase("working");
    setMessage("");
    try {
      const result = await approve({
        userCode: code,
        ...(selected === NEW_PROJECT ? { newProjectName: newName.trim() || defaultName } : { projectId: selected as Id<"projects">, keyName }),
      });
      setConnectedName(result.projectName);
      setPhase("approved");
    } catch (error) {
      setPhase("idle");
      setMessage(approvalErrorMessage(error));
    }
  }

  async function refuse() {
    await deny({ userCode: code });
    setPhase("denied");
  }

  let body;
  if (!code) body = <Notice>This link is missing its code. Run <Mono>npx &quot;@uncoil.dev/sdk&quot; login</Mono> in your terminal again.</Notice>;
  else if (auth.status === "loading") body = <Notice>Checking your account…</Notice>;
  else if (auth.status === "error") body = <Notice>We could not check your sign-in. Reload this page.</Notice>;
  else if (!signedIn) {
    body = (
      <>
        <Notice>Sign in, or create a free account, to connect your terminal. Your code is <Mono>{code}</Mono>.</Notice>
        <ActionLink href={`/sign-in?redirect_url=${encodeURIComponent(here)}`}>Sign in</ActionLink>
        <ActionLink href={`/sign-up?redirect_url=${encodeURIComponent(here)}`} quiet>Create a free account</ActionLink>
      </>
    );
  } else if (phase === "approved") {
    body = (
      <>
        <div role="status" className="border-l-[6px] border-[#f4d44d] bg-[#090909] p-5 text-[#eceae3]">
          <p className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.14em] text-[#f4d44d]"><Check className="size-4" aria-hidden="true" />Connected</p>
          <p className="mt-3 font-pixel text-2xl leading-tight tracking-[-0.04em] break-words">{connectedName}</p>
          <p className="mt-3 text-sm leading-6 text-[#eceae3]/85">Go back to your terminal. It saves the key and finishes on its own.</p>
        </div>
        <ActionLink href="/dashboard" quiet>Open dashboard</ActionLink>
      </>
    );
  } else if (phase === "denied") body = <Notice>Cancelled. Nothing was connected.</Notice>;
  else if (request === undefined || projects === undefined) body = <Notice>Loading…</Notice>;
  else if (!request || request.state === "invalid") body = <Notice>We do not know this code. Run <Mono>npx &quot;@uncoil.dev/sdk&quot; login</Mono> again and open the new link.</Notice>;
  else if (request.state === "expired") body = <Notice>This code has expired. Run <Mono>npx &quot;@uncoil.dev/sdk&quot; login</Mono> again.</Notice>;
  else if (request.state === "done") body = <Notice>This code was already used.</Notice>;
  else {
    body = (
      <>
        <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-black/65">Code from your terminal</p>
        <p className="mt-2 bg-[#090909] px-4 py-3 font-mono text-3xl tracking-[0.16em] text-[#f4d44d] sm:text-4xl">{request.userCode}</p>
        <p className="mt-3 border border-black bg-[#fff4b5] p-3 text-sm leading-6 text-black">Only continue if you, or a coding agent you are working with, just started this sign-in and the same code is on your screen. If someone sent you this link, close it.</p>
        <fieldset className="mt-6">
          <legend className="font-mono text-[10px] uppercase tracking-[0.14em] text-black/65">Choose a project</legend>
          <div className="mt-3 grid gap-2">
            {list.map((project) => (
              <Choice key={String(project._id)} checked={selected === String(project._id)} onSelect={() => setChoice(String(project._id))} label={project.name} disabled={project.canAdmin === false} hint={project.canAdmin === false ? "Needs an admin" : project === waiting ? "Your setup page is waiting" : project.apiKeyLastUsedAt ? "Already sending data" : "No data yet"} />
            ))}
            <Choice checked={selected === NEW_PROJECT} onSelect={() => setChoice(NEW_PROJECT)} label="Create a new project" />
          </div>
          {needAdmin.length ? (
            <p className="mt-3 break-words border border-black/25 bg-[#f7f6f1] p-3 text-sm leading-6 text-black/80">
              Only an owner or admin of your workspace can make a key for {needAdmin.length === 1 ? needAdmin[0].name : "the projects marked \u201cNeeds an admin\u201d"}. Ask one of them for a key and set it as <Mono>UNCOIL_API_KEY</Mono>. Runs sent to a new project will not show up in {needAdmin.length === 1 ? "that one" : "those"}.
            </p>
          ) : null}
          {selected === NEW_PROJECT ? (
            <input value={newName} onChange={(event) => setNewName(event.target.value)} maxLength={80} placeholder={defaultName} aria-label="New project name" className="mt-3 h-12 w-full border border-black/30 bg-white px-3 text-base text-black outline-none transition-colors focus:border-black" />
          ) : null}
          {waiting && selected !== null && selected !== String(waiting._id) ? (
            <p role="status" className="mt-3 break-words border border-black bg-[#fff4b5] p-3 text-sm leading-6 text-black">Your setup page is waiting for {waiting.name}. A run sent anywhere else will not show up there.</p>
          ) : null}
          {selectedProject ? (
            <label className="mt-3 block text-sm leading-6 text-black/80">
              Name this key, so you can tell your computers apart (optional)
              <input value={keyName} onChange={(event) => setKeyName(event.target.value)} maxLength={60} placeholder="Work laptop" className="mt-1 h-12 w-full border border-black/30 bg-white px-3 text-base text-black outline-none transition-colors focus:border-black" />
            </label>
          ) : null}
        </fieldset>
        <section aria-live="polite" className="mt-6 border border-black/25 bg-[#f7f6f1] p-4">
          <h3 className="font-mono text-[10px] uppercase tracking-[0.14em] text-black/65">What happens when you connect</h3>
          {summary.steps.length ? (
            <ol className="mt-3 grid gap-2">
              {summary.steps.map((step, i) => (
                <li key={step} className="flex gap-3 text-sm leading-6 text-black/80"><span className="mt-0.5 inline-flex size-5 shrink-0 items-center justify-center bg-[#090909] font-mono text-[10px] text-[#f4d44d]">{i + 1}</span>{step}</li>
              ))}
            </ol>
          ) : <p className="mt-2 text-sm leading-6 text-black/70">Choose a project above, or create a new one, to see what changes.</p>}
        </section>
        {message ? <p role="alert" className="mt-4 border-l-[6px] border-[#f4d44d] bg-[#090909] p-3 text-sm leading-6 text-[#eceae3]">{message}{selectedProject && /key_(paused|limit)/.test(message) ? <> <Link href={`/dashboard/${selectedProject._id}/settings?tab=api-keys`} target="_blank" className="underline underline-offset-4">Open its API keys</Link></> : null}</p> : null}
        <button disabled={phase === "working" || !selected} onClick={() => void confirm()} className="active-press mt-4 flex min-h-12 w-full items-center justify-between gap-3 border-2 border-[#090909] bg-[#f4d44d] px-4 py-2 text-left font-mono text-[11px] font-medium uppercase leading-4 tracking-[0.14em] text-[#090909] shadow-[5px_5px_0_0_#090909] transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-[7px_7px_0_0_#090909] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0 disabled:hover:shadow-[5px_5px_0_0_#090909]">
          <span className="min-w-0 break-words">{phase === "working" ? "Connecting…" : summary.button}</span><ArrowRight className="size-4 shrink-0" aria-hidden="true" />
        </button>
        <button onClick={() => void refuse()} className="mt-2 inline-flex min-h-11 items-center font-mono text-[10px] uppercase tracking-[0.13em] text-black/70 underline underline-offset-4 hover:text-black focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909]">Cancel</button>
      </>
    );
  }

  return (
    <AuthFrame
      next="sign-in"
      marks="terminal"
      title="Connect your terminal"
      line="Check the code matches your terminal, choose a project, and the key goes straight to your machine."
      form={<div>{body}</div>}
      aside={<SafetyPanel />}
      asideLabel="Why connecting your terminal is safe"
    />
  );
}

function Notice({ children }: { children: React.ReactNode }) { return <p role="status" className="border-l-[6px] border-[#090909] bg-white p-4 text-sm leading-6 text-black/75">{children}</p>; }
function Mono({ children }: { children: React.ReactNode }) { return <code className="font-mono text-[0.9em] text-black">{children}</code>; }
function ActionLink({ href, children, quiet }: { href: string; children: React.ReactNode; quiet?: boolean }) {
  const tone = quiet ? "border-2 border-[#090909] text-black hover:bg-[#090909] hover:text-[#eceae3]" : "border-2 border-[#090909] bg-[#f4d44d] text-[#090909] shadow-[5px_5px_0_0_#090909] hover:-translate-y-0.5 hover:shadow-[7px_7px_0_0_#090909]";
  return <Link href={href} className={`active-press mt-3 flex h-12 items-center justify-between px-4 font-mono text-[11px] uppercase tracking-[0.14em] transition-[transform,box-shadow,background-color,color] duration-200 ${tone}`}>{children}<ArrowRight className="size-4" aria-hidden="true" /></Link>;
}
function Choice({ checked, onSelect, label, hint, disabled = false }: { checked: boolean; onSelect: () => void; label: string; hint?: string; disabled?: boolean }) {
  return (
    <label className={`flex min-h-14 items-center justify-between gap-3 border px-3 py-2 text-sm transition-colors has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-[#090909] ${checked ? "cursor-pointer border-black bg-[#fff4b5] shadow-[inset_6px_0_0_#f4d44d]" : disabled ? "cursor-not-allowed border-black/15 bg-transparent text-black/60" : "cursor-pointer border-black/30 bg-white hover:border-black"}`}>
      <span className="flex min-w-0 items-center gap-3 pl-1">
        <input type="radio" name="project" checked={checked} disabled={disabled} onChange={onSelect} className="peer sr-only" />
        <span aria-hidden="true" className="flex size-4 shrink-0 items-center justify-center border border-black bg-white"><span className={`size-2 bg-[#090909] ${checked ? "" : "hidden"}`} /></span>
        <span className="min-w-0 break-words font-medium">{label}</span>
      </span>
      {hint ? <span className="shrink-0 text-right font-mono text-[10px] uppercase tracking-[0.1em] text-black/65">{hint}</span> : null}
    </label>
  );
}
