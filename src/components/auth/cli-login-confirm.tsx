"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { ArrowRight, Check } from "lucide-react";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { canApproveTerminalLogin, terminalLoginSummary } from "@/lib/cli-login-selection";
import { AuthStage } from "@/components/auth/auth-stage";
import { CliLinkScene } from "@/components/auth/cli-link-scene";
import { useConvexAuthReadiness } from "@/hooks/use-convex-auth-readiness";

const NEW_PROJECT = "new";

function approvalErrorMessage(error: unknown) {
  const text = error instanceof Error ? error.message.toLowerCase() : "";
  if (text.includes("expired")) return "This code has expired. Run the command in your terminal again.";
  if (text.includes("already used")) return "This code was already used. Run the command in your terminal again for a fresh code.";
  if (text.includes("replace_confirm_required")) return "This project needs confirmation before its API key can be replaced. Select it again and confirm the replacement.";
  if (text.includes("not authenticated")) return "Your sign-in session expired. Sign in again, then reopen the terminal link.";
  if (text.includes("access denied") || text.includes("admin access required")) {
    return "Your account cannot manage this project. Choose a project you administer, or create a new one.";
  }
  if (text.includes("too many")) return "Too many connection attempts. Wait a few minutes, then run the login command again.";
  return "We could not connect this terminal. Check your connection and project access, then try again with a fresh code.";
}

/** The browser half of `npx @uncoil.dev/sdk login`: confirm the code, pick a project, send the key to the terminal. */
export function CliLoginConfirm() {
  const code = useSearchParams().get("code") ?? "";
  const auth = useConvexAuthReadiness();
  const signedIn = auth.status === "authenticated";
  const request = useQuery(api.deviceLogins.lookup, signedIn && code ? { userCode: code } : "skip");
  const projects = useQuery(api.projects.getProjectsByUserOrOrg, signedIn ? {} : "skip");
  const approve = useMutation(api.deviceLogins.approve);
  const deny = useMutation(api.deviceLogins.deny);

  const [choice, setChoice] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [replaceOk, setReplaceOk] = useState(false);
  const [phase, setPhase] = useState<"idle" | "working" | "approved" | "denied">("idle");
  const [message, setMessage] = useState("");
  const [connectedName, setConnectedName] = useState("");

  const here = `/cli/login?code=${encodeURIComponent(code)}`;
  const list = projects ?? [];
  const selected = choice;
  const selectedProject = list.find((project) => String(project._id) === selected);
  const needsReplace = Boolean(selectedProject?.apiKeyLastUsedAt);
  const defaultName = request && request.state === "pending" ? request.newProjectName ?? "My first project" : "My first project";

  const summary = terminalLoginSummary(
    selected === null
      ? { kind: "none" }
      : selected === NEW_PROJECT
        ? { kind: "new", name: newName.trim() || defaultName }
        : { kind: "existing", name: selectedProject?.name ?? "this project", replacesKey: needsReplace },
  );

  async function confirm() {
    if (!canApproveTerminalLogin(selected, needsReplace, replaceOk)) return;
    setPhase("working");
    setMessage("");
    try {
      const result = await approve({
        userCode: code,
        ...(selected === NEW_PROJECT ? { newProjectName: newName.trim() || defaultName } : { projectId: selected as Id<"projects">, confirmReplace: replaceOk }),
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
  if (!code) body = <Notice>This link is missing its code. Run <Mono>npx @uncoil.dev/sdk login</Mono> in your terminal again.</Notice>;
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
        <div role="status" className="mt-6 border-l-[6px] border-[#f4d44d] bg-[#090909] p-5 text-[#eceae3]">
          <p className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.14em] text-[#f4d44d]"><Check className="size-4" aria-hidden="true" />Connected</p>
          <p className="mt-3 font-pixel text-2xl leading-tight tracking-[-0.04em] break-words">{connectedName}</p>
          <p className="mt-3 text-sm leading-6 text-[#eceae3]/85">Go back to your terminal. It saves the key and finishes on its own.</p>
        </div>
        <ActionLink href="/dashboard" quiet>Open dashboard</ActionLink>
      </>
    );
  } else if (phase === "denied") body = <Notice>Cancelled. Nothing was connected.</Notice>;
  else if (request === undefined || projects === undefined) body = <Notice>Loading…</Notice>;
  else if (!request || request.state === "invalid") body = <Notice>We do not know this code. Run <Mono>npx @uncoil.dev/sdk login</Mono> again and open the new link.</Notice>;
  else if (request.state === "expired") body = <Notice>This code has expired. Run <Mono>npx @uncoil.dev/sdk login</Mono> again.</Notice>;
  else if (request.state === "done") body = <Notice>This code was already used.</Notice>;
  else {
    body = (
      <>
        <p className="mt-6 font-mono text-[10px] uppercase tracking-[0.14em] text-black/65">Code from your terminal</p>
        <p className="mt-2 bg-[#090909] px-4 py-3 font-mono text-3xl tracking-[0.16em] text-[#f4d44d] sm:text-4xl">{request.userCode}</p>
        <p className="mt-3 border border-black bg-[#fff4b5] p-3 text-sm leading-6 text-black">Only continue if you just ran <Mono>npx @uncoil.dev/sdk login</Mono> yourself and the same code is on your screen. If someone sent you this link, close it.</p>
        <fieldset className="mt-6">
          <legend className="font-mono text-[10px] uppercase tracking-[0.14em] text-black/65">Send traces to</legend>
          <div className="mt-3 grid gap-2">
            {list.map((project) => (
              <Choice key={String(project._id)} checked={selected === String(project._id)} onSelect={() => { setChoice(String(project._id)); setReplaceOk(false); }} label={project.name} hint={project.apiKeyLastUsedAt ? "Already sending data" : "No data yet"} />
            ))}
            <Choice checked={selected === NEW_PROJECT} onSelect={() => setChoice(NEW_PROJECT)} label="Create a new project" />
          </div>
          {selected === NEW_PROJECT ? (
            <input value={newName} onChange={(event) => setNewName(event.target.value)} maxLength={80} placeholder={defaultName} aria-label="New project name" className="mt-3 h-12 w-full border border-black/30 bg-white px-3 text-base text-black outline-none transition-colors focus:border-black" />
          ) : null}
          {needsReplace ? (
            <label className="mt-3 flex cursor-pointer items-start gap-3 border border-black bg-[#fff4b5] p-3 text-sm leading-6 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-[#090909]">
              <input type="checkbox" checked={replaceOk} onChange={(event) => setReplaceOk(event.target.checked)} className="mt-1 size-4 shrink-0 accent-[#090909]" />
              <span>This project is already sending data. Anything using the old key will stop until it gets the new one.</span>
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
        {message ? <p role="alert" className="mt-4 border-l-[6px] border-[#f4d44d] bg-[#090909] p-3 text-sm leading-6 text-[#eceae3]">{message}</p> : null}
        <button disabled={phase === "working" || !canApproveTerminalLogin(selected, needsReplace, replaceOk)} onClick={() => void confirm()} className="active-press mt-4 flex min-h-12 w-full items-center justify-between gap-3 bg-[#090909] px-4 py-2 text-left font-mono text-[10px] uppercase leading-4 tracking-[0.13em] text-white transition-colors hover:bg-[#f4d44d] hover:text-black focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-[#090909] disabled:hover:text-white">
          <span className="min-w-0 break-words">{phase === "working" ? "Connecting…" : summary.button}</span><ArrowRight className="size-4 shrink-0" aria-hidden="true" />
        </button>
        <button onClick={() => void refuse()} className="mt-2 inline-flex min-h-11 items-center font-mono text-[10px] uppercase tracking-[0.13em] text-black/70 underline underline-offset-4 hover:text-black focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909]">Cancel</button>
      </>
    );
  }

  return (
    <AuthStage
      scene={<CliLinkScene code={code} projectName={selected === NEW_PROJECT ? newName.trim() || defaultName : selectedProject?.name} />}
      eyebrow="Connect your terminal"
      title="Your code, one project."
      body="Check the code matches your terminal, pick where its traces should go, and the key goes straight to your machine."
      sceneLabel="How your terminal connects to a project"
    >
      <div>
        <h2 className="font-pixel text-4xl leading-none tracking-[-0.06em]">Connect your terminal</h2>
        <p className="mt-3 text-sm leading-6 text-black/60">Link this machine to an Uncoil project in one step.</p>
        {body}
      </div>
    </AuthStage>
  );
}

function Notice({ children }: { children: React.ReactNode }) { return <p role="status" className="mt-6 border-l-[6px] border-[#090909] bg-white p-4 text-sm leading-6 text-black/75">{children}</p>; }
function Mono({ children }: { children: React.ReactNode }) { return <code className="font-mono text-[0.9em] text-black">{children}</code>; }
function ActionLink({ href, children, quiet }: { href: string; children: React.ReactNode; quiet?: boolean }) {
  const tone = quiet ? "border border-black/30 bg-white text-black hover:border-black hover:bg-[#f4d44d]" : "bg-[#090909] text-white hover:bg-[#f4d44d] hover:text-black";
  return <Link href={href} className={`active-press mt-3 flex h-12 items-center justify-between px-4 font-mono text-[10px] uppercase tracking-[0.13em] transition-colors ${tone}`}>{children}<ArrowRight className="size-4" aria-hidden="true" /></Link>;
}
function Choice({ checked, onSelect, label, hint }: { checked: boolean; onSelect: () => void; label: string; hint?: string }) {
  return (
    <label className={`flex min-h-14 cursor-pointer items-center justify-between gap-3 border px-3 py-2 text-sm transition-colors has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-[#090909] ${checked ? "border-black bg-[#fff4b5] shadow-[inset_6px_0_0_#f4d44d]" : "border-black/30 bg-white hover:border-black"}`}>
      <span className="flex min-w-0 items-center gap-3 pl-1">
        <input type="radio" name="project" checked={checked} onChange={onSelect} className="peer sr-only" />
        <span aria-hidden="true" className="flex size-4 shrink-0 items-center justify-center border border-black bg-white"><span className={`size-2 bg-[#090909] ${checked ? "" : "hidden"}`} /></span>
        <span className="min-w-0 break-words font-medium">{label}</span>
      </span>
      {hint ? <span className="shrink-0 text-right font-mono text-[10px] uppercase tracking-[0.1em] text-black/65">{hint}</span> : null}
    </label>
  );
}
