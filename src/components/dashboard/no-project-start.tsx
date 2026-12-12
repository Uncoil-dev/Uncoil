"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation } from "convex/react";
import { api } from "convex/_generated/api";
import { Button, card, eyebrow } from "@/components/dashboard/settings-kit";
import { PageScene } from "@/components/dashboard/page-scenes";
import { SampleProjectCard } from "@/components/dashboard/sample-project-card";
import { AccountPlanBar } from "@/components/dashboard/hub/account-plan-bar";
import { setOneTimeApiKey } from "@/lib/onboarding-client-state";
import { authClient } from "@/lib/auth-client";
import { projectCreateError } from "@/lib/project-errors";
import { CHECK_EMAIL_PATH } from "@/components/auth/confirm-email";

const API_KEY_COPIED_STORAGE_KEY = "uncoil.onboarding.apiKeyCopied";
const PROJECT_ID_STORAGE_KEY = "uncoil.onboarding.projectId";
const PROJECT_NAME_STORAGE_KEY = "uncoil.onboarding.projectName";
const LAST_PROJECT_STORAGE_KEY = "uncoil.lastProjectId";

const STEPS = [
  ["1", "Create a project", "One click. It holds your traces, costs and alerts."],
  ["2", "Copy your key", "Shown once, so you can paste it into your agent."],
  ["3", "Send a trace", "Add two lines of code and your first run shows up here."],
];

/** Start screen for a signed-in account with no project: one button makes a project and goes to the key step. */
export function NoProjectStart() {
  const router = useRouter();
  const createProject = useMutation(api.projects.createProject);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { data: session } = authClient.useSession();
  const unconfirmed = session?.user.emailVerified === false;

  // A project needs a confirmed email, so an unconfirmed account goes to the confirm screen first.
  useEffect(() => {
    if (unconfirmed) router.replace(CHECK_EMAIL_PATH);
  }, [router, unconfirmed]);

  async function create() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await createProject({ name: "my-first-project" });
      setOneTimeApiKey(result.plaintextApiKey);
      window.sessionStorage.removeItem(API_KEY_COPIED_STORAGE_KEY);
      window.sessionStorage.setItem(PROJECT_ID_STORAGE_KEY, result.projectId);
      window.sessionStorage.setItem(PROJECT_NAME_STORAGE_KEY, result.name);
      window.localStorage.setItem(LAST_PROJECT_STORAGE_KEY, result.projectId);
      router.push("/onboarding/api-key");
    } catch (err) {
      const failure = projectCreateError(err, "Could not create the project. Try again.");
      if (failure.code === "email_not_verified") return router.replace(CHECK_EMAIL_PATH);
      setError(failure.message);
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-[70svh] w-full max-w-3xl flex-col justify-center px-4 py-10" data-testid="no-project-start">
      <div className="mb-4"><AccountPlanBar /></div>
      <div className={`${card} relative p-6 md:p-10`}>
        <PageScene kind="start" className="absolute bottom-6 right-10 hidden xl:block" />
        <p className={`${eyebrow} !text-[#F4D44D]`}>Welcome to Uncoil</p>
        <h1 className="mt-3 font-pixel text-3xl normal-case tracking-[-0.04em] text-[#E6E9EE] md:text-4xl">See what your AI agent really did.</h1>
        <p className="mt-4 max-w-xl font-sans text-[13px] leading-6 text-[#8B93A1]">
          Create a project to get an API key. Next you copy the key, add two lines of code, and your first run appears here.
        </p>
        <div className="mt-7 flex flex-wrap items-center gap-4">
          <Button tone="primary" onClick={create} disabled={busy} className="h-11 px-6 text-[11px]">
            {busy ? "Creating..." : "Create my project →"}
          </Button>
          <Link href="/onboarding/project" className="font-mono text-[11px] text-[#8B93A1] underline-offset-4 hover:text-[#E6E9EE] hover:underline">
            I want to pick a name
          </Link>
        </div>
        {error ? <p role="alert" className="mt-4 text-[13px] text-[#FF8A8A]">{error}</p> : null}
      </div>
      <ol className="mt-4 grid gap-px border border-[#262C35] bg-[#262C35] md:grid-cols-3">
        {STEPS.map(([n, title, body]) => (
          <li key={n} className="bg-[#0E1115] p-5">
            <span className="font-mono text-[11px] text-[#F4D44D]">{n}</span>
            <p className="mt-2 font-mono text-[13px] text-[#E6E9EE]">{title}</p>
            <p className="mt-1 font-sans text-xs leading-5 text-[#8B93A1]">{body}</p>
          </li>
        ))}
      </ol>
      <SampleProjectCard />
    </main>
  );
}
