"use client";

import Link from "next/link";
import { Suspense, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { api } from "convex/_generated/api";
import { CheckoutShell, ReceiptScene } from "@/components/checkout/checkout-shell";
import { ConvexAuthState } from "@/components/auth/convex-auth-state";
import { useConvexAuthReadiness } from "@/hooks/use-convex-auth-readiness";
import { projectCreateError } from "@/lib/project-errors";
import { setOneTimeApiKey } from "@/lib/onboarding-client-state";
import { claimableProjects } from "@/lib/billing-links";

const API_KEY_COPIED_STORAGE_KEY = "uncoil.onboarding.apiKeyCopied";
const PROJECT_ID_STORAGE_KEY = "uncoil.onboarding.projectId";
const PROJECT_NAME_STORAGE_KEY = "uncoil.onboarding.projectName";
const LAST_PROJECT_STORAGE_KEY = "uncoil.lastProjectId";

/** Landing page after a pay-first checkout: make the login, name the project, and the paid plan attaches to it. */
function Welcome() {
  const router = useRouter();
  const sessionId = useSearchParams().get("session_id") ?? "";
  const auth = useConvexAuthReadiness();
  const createProject = useMutation(api.projects.createProject);
  // Signed-in customers can put the plan on a project they already have (Free accounts can only own two Free projects).
  const existing = claimableProjects(useQuery(api.projects.getProjectsByUserOrOrg, auth.isAuthenticated ? {} : "skip"));
  const [name, setName] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const returnPath = `/pricing/checkout/welcome?session_id=${encodeURIComponent(sessionId)}`;
  const valid = sessionId.startsWith("cs_");

  async function claim(projectId: string) {
    const response = await fetch("/api/stripe/claim", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sessionId, projectId }),
    });
    const data = await response.json().catch(() => ({})) as { error?: string };
    if (!response.ok) throw new Error(data.error ?? "Could not link your payment.");
  }

  async function attachExisting(projectId: string) {
    setPending(true);
    setError("");
    try {
      await claim(projectId);
      window.localStorage.setItem(LAST_PROJECT_STORAGE_KEY, projectId);
      router.push(`/dashboard/${projectId}/billing?checkout=success`);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not link your payment.");
      setPending(false);
    }
  }

  async function finish() {
    const trimmed = name.trim();
    if (!trimmed) return;
    setPending(true);
    setError("");
    try {
      const result = await createProject({ name: trimmed });
      await claim(result.projectId);
      setOneTimeApiKey(result.plaintextApiKey);
      window.sessionStorage.removeItem(API_KEY_COPIED_STORAGE_KEY);
      window.sessionStorage.setItem(PROJECT_ID_STORAGE_KEY, result.projectId);
      window.sessionStorage.setItem(PROJECT_NAME_STORAGE_KEY, result.name);
      window.localStorage.setItem(LAST_PROJECT_STORAGE_KEY, result.projectId);
      router.push("/onboarding/api-key");
    } catch (failure) {
      setError(failure instanceof Error && failure.message.includes("payment") ? failure.message : projectCreateError(failure, "Could not finish setup.").message);
      setPending(false);
    }
  }

  const aside = (
    <ReceiptScene
      label="Stripe · checkout complete"
      heading="You're in."
      rows={[{ text: "Checkout complete", state: "done" }, { text: "Make your login", state: "next" }, { text: "Name your first project", state: "later" }, { text: "Copy your key, send a trace", state: "later" }]}
      totalLabel="Status"
      total="Done"
      stamp="Done"
      caption="Receipt showing checkout is complete and three setup steps remain."
    />
  );

  return (
    <CheckoutShell aside={aside}>
      <ol className="grid grid-cols-3 gap-[2px] font-mono text-[10px] uppercase tracking-[0.12em]" aria-label="Setup steps">
        {["Pay", "Create login", "Send a trace"].map((label, i) => {
          const current = i === 1;
          return (
            <li key={label} aria-current={current ? "step" : undefined} className={`border-t-4 pt-3 ${i <= 1 ? "border-black" : "border-black/20 text-black/40"}`}>
              <span className={current ? "bg-[#f4d44d] px-1.5 py-0.5" : ""}>{i + 1}. {label}</span>
            </li>
          );
        })}
      </ol>

      <h2 className="mt-10 font-pixel text-5xl leading-[0.92] tracking-[-0.07em] md:text-6xl">{!valid ? "No payment found." : auth.isAuthenticated ? (existing.length ? "Pick your project." : "Name your project.") : "Make your login."}</h2>

      {!valid ? (
        <p className="mt-6 text-sm leading-6 text-black/70">This link is missing its payment. Open the link from your Stripe receipt, or <Link href="/pricing" className="underline underline-offset-4">go back to pricing</Link>.</p>
      ) : auth.status === "error" ? <div className="mt-8"><ConvexAuthState mode="error" redirectPath={returnPath} /></div> : auth.status === "loading" ? (
        <p className="mt-8 border-t border-black/20 pt-6 font-mono text-[10px] uppercase tracking-[0.12em]" role="status">One moment…</p>
      ) : !auth.isAuthenticated ? (
        <div className="mt-8 border-t border-black/20 pt-6">
          <p className="text-sm leading-6 text-black/70">Your payment is safe. Create the login that owns this plan. Use the email on your Stripe receipt.</p>
          <div className="mt-6 grid gap-3 sm:grid-cols-2">
            <Link href={`/sign-up?redirect_url=${encodeURIComponent(returnPath)}`} className="group flex min-h-14 items-center justify-between bg-[#f4d44d] px-5 font-mono text-[11px] uppercase tracking-[0.14em] text-black outline outline-2 outline-black hover:bg-black hover:text-[#f4d44d]">Create login <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" /></Link>
            <Link href={`/sign-in?redirect_url=${encodeURIComponent(returnPath)}`} className="flex min-h-14 items-center justify-between border-2 border-black px-5 font-mono text-[11px] uppercase tracking-[0.14em] hover:bg-black hover:text-[#eceae3]">I have one <ArrowRight className="size-4" aria-hidden="true" /></Link>
          </div>
        </div>
      ) : (
        <form className="mt-8 border-t border-black/20 pt-6" onSubmit={(event) => { event.preventDefault(); void finish(); }}>
          {existing.length ? (
            <div className="mb-8">
              <p className="text-sm leading-6 text-black/70">Put this plan on a project you already have:</p>
              <div className="mt-3 grid gap-2">
                {existing.map((project) => (
                  <button key={project._id} type="button" disabled={pending} onClick={() => void attachExisting(project._id)} className="flex min-h-12 items-center justify-between border-2 border-black bg-white px-4 font-mono text-sm hover:bg-black hover:text-[#eceae3] disabled:opacity-50">
                    {project.name} <ArrowRight className="size-4" aria-hidden="true" />
                  </button>
                ))}
              </div>
              <p className="mt-6 font-mono text-[10px] uppercase tracking-[0.14em] text-black/55">Or start a new one</p>
            </div>
          ) : null}
          <p className="text-sm leading-6 text-black/70">A project holds the traces for one agent or app. You can add more later.</p>
          <label htmlFor="welcome-project" className="mt-6 block font-mono text-[10px] uppercase tracking-[0.14em] text-black/55">Project name</label>
          <input id="welcome-project" autoFocus autoComplete="off" required value={name} onChange={(event) => setName(event.target.value)} placeholder="production-agents" className="mt-2 h-14 w-full border-2 border-black bg-white px-4 font-mono text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f4d44d]" />
          {error ? <p role="alert" className="mt-4 border-2 border-black bg-[#fff4b5] p-3 text-sm">{error}</p> : null}
          <button type="submit" disabled={pending || !name.trim()} className="group mt-6 flex min-h-16 w-full items-center justify-between bg-[#f4d44d] px-5 font-mono text-xs uppercase tracking-[0.14em] text-black outline outline-2 outline-black hover:bg-black hover:text-[#f4d44d] disabled:opacity-50">
            <span>{pending ? "Setting up…" : "Create project and get my key"}</span><ArrowRight className="size-5 transition-transform group-hover:translate-x-1" aria-hidden="true" />
          </button>
        </form>
      )}
    </CheckoutShell>
  );
}

export default function CheckoutWelcomePage() {
  return <Suspense fallback={null}><Welcome /></Suspense>;
}
