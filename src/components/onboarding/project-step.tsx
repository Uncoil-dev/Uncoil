"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { authClient } from "@/lib/auth-client";
import { useMutation } from "convex/react";
import { api } from "convex/_generated/api";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { captureAnalytics } from "@/lib/analytics";
import { MAX_PROJECT_NAME_LENGTH, projectCreateError, projectNameError } from "@/lib/project-errors";

import { OnboardingHeader } from "@/components/onboarding/onboarding-shell";
import { publishOnboardingDraft } from "@/components/onboarding/onboarding-draft";
import { setOneTimeApiKey } from "@/lib/onboarding-client-state";
import { ConvexAuthState } from "@/components/auth/convex-auth-state";
import { useConvexAuthReadiness } from "@/hooks/use-convex-auth-readiness";
import { queuedSubmitAction, verificationSentMessage } from "@/components/onboarding/project-step-queue";

const API_KEY_COPIED_STORAGE_KEY = "uncoil.onboarding.apiKeyCopied";
const PROJECT_ID_STORAGE_KEY = "uncoil.onboarding.projectId";
const PROJECT_NAME_STORAGE_KEY = "uncoil.onboarding.projectName";
const LAST_PROJECT_STORAGE_KEY = "uncoil.lastProjectId";
const isPostHogConfigured = Boolean(
  process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN &&
    process.env.NEXT_PUBLIC_POSTHOG_HOST,
);

export function ProjectStep() {
  const router = useRouter();
  const { data: session, isPending: isSessionPending } = authClient.useSession();
  const auth = useConvexAuthReadiness();
  const isConvexLoading = auth.status === "loading";
  const isAuthenticated = auth.isAuthenticated;
  const createProject = useMutation(api.projects.createProject);
  const saveAnswer = useMutation(api.onboardingAnswers.submit);
  const [goal, setGoal] = useState("");
  // A ready name lets people press Enter straight away; it is selected on focus so typing replaces it.
  const [name, setName] = useState("my-first-agent");
  const [error, setError] = useState("");
  const [needsVerification, setNeedsVerification] = useState(false);
  const [verificationSent, setVerificationSent] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const readyWaiter = useRef<((status: typeof auth.status) => void) | null>(null);
  const [sentTo, setSentTo] = useState("");

  async function resendVerification() {
    if (!session?.user.email) return;
    const email = session.user.email;
    await authClient.sendVerificationEmail({ email, callbackURL: "/onboarding/project" }).catch(() => undefined);
    setSentTo(email);
    setVerificationSent(true);
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = name.trim();
    if (isCreating) return;
    const nameProblem = projectNameError(trimmed);
    if (nameProblem) {
      setError(nameProblem);
      return;
    }

    if (!isSessionPending && !session) {
      router.push("/sign-in");
      return;
    }

    if (isConvexLoading) {
      // Hold the submit and run it as soon as the workspace session settles.
      setError("");
      setIsCreating(true);
      const status = await new Promise<typeof auth.status>((resolve) => { readyWaiter.current = resolve; });
      if (queuedSubmitAction(true, status) !== "run") {
        setIsCreating(false);
        setError("Still getting your account ready. Try again in a moment.");
        return;
      }
      await createNow(trimmed);
      return;
    }

    if (!isAuthenticated) {
      setError("Still getting your account ready. Try again in a moment.");
      return;
    }

    await createNow(trimmed);
  }

  async function createNow(trimmed: string) {
    setIsCreating(true);
    setError("");
    try {
      const result = await createProject({ name: trimmed });
      // Optional and best effort: a failed save never blocks the project.
      if (goal.trim()) void saveAnswer({ answer: goal.trim() }).catch(() => undefined);
      void fetch("/api/lifecycle/onboarding-reminder", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ projectId: result.projectId, projectName: trimmed }) }).catch(() => undefined);
      if (isPostHogConfigured) {
        captureAnalytics("project_created", { creation_flow: "onboarding" });
      }
      setOneTimeApiKey(result.plaintextApiKey);
      window.sessionStorage.removeItem(API_KEY_COPIED_STORAGE_KEY);
      window.sessionStorage.setItem(PROJECT_ID_STORAGE_KEY, result.projectId);
      window.sessionStorage.setItem(PROJECT_NAME_STORAGE_KEY, result.name);
      window.localStorage.setItem(LAST_PROJECT_STORAGE_KEY, result.projectId);
      router.push("/onboarding/api-key");
    } catch (err) {
      const failure = projectCreateError(err);
      setNeedsVerification(failure.code === "email_not_verified");
      setError(failure.message);
    } finally {
      setIsCreating(false);
    }
  }

  useEffect(() => {
    if (auth.status === "loading") return;
    readyWaiter.current?.(auth.status);
    readyWaiter.current = null;
  }, [auth.status]);

  if (isSessionPending) {
    return (
      <div className="border border-black/15 bg-[#f3f2ed] px-4 py-3 font-mono text-[13px] text-black/55">
        Checking your sign-in...
      </div>
    );
  }

  if (!session) {
    return (
      <div className="border border-black/15 bg-white px-5 py-5">
        <p className="font-mono text-[13px] text-black/75">Sign in to create a project.</p>
        <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2">
          <Link href={`/sign-in?redirect_url=${encodeURIComponent("/onboarding/project")}`} className="inline-flex min-h-11 items-center bg-[#090909] px-5 font-mono text-[11px] uppercase tracking-[0.12em] text-white transition-colors hover:bg-[#f4d44d] hover:text-black">Sign in</Link>
          <Link href={`/sign-up?redirect_url=${encodeURIComponent("/onboarding/project")}`} className="inline-flex min-h-11 items-center font-mono text-[11px] uppercase tracking-[0.12em] text-black underline underline-offset-4 hover:no-underline">Create a free account</Link>
        </div>
      </div>
    );
  }

  if (auth.status === "error") return <ConvexAuthState mode="error" redirectPath="/onboarding/project" />;

  if (isConvexLoading || !isAuthenticated) {
    return (
      <div className="border border-black/15 bg-[#f3f2ed] px-4 py-3 font-mono text-[13px] text-black/55">
        Getting your workspace ready...
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit}>
      <OnboardingHeader
        title="Name your first project."
        description="Pick a name for the agent or product you want to see inside. You can rename it any time."
      />
      <label
        htmlFor="project-name"
        className="mb-2 block text-[11px] uppercase tracking-wide text-black/60"
      >
        Project name
      </label>
      <input
        id="project-name"
        value={name}
        autoFocus
        maxLength={MAX_PROJECT_NAME_LENGTH}
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => { setName(event.target.value); publishOnboardingDraft({ name: event.target.value }); }}
        placeholder="research-agent-prod"
        className="h-14 w-full border border-black bg-[#f3f2ed] px-4 font-mono text-base text-black outline-none transition-colors placeholder:text-black/55 focus:bg-white focus:shadow-[4px_4px_0_#f4d44d]"
      />
      <div className="mt-3 flex flex-wrap gap-2" aria-label="Name ideas">
        {["support-agent", "research-agent", "my-first-agent"].map((idea) => (
          <button
            key={idea}
            type="button"
            onClick={() => { setName(idea); publishOnboardingDraft({ name: idea }); }}
            className="border border-black/20 px-2.5 py-1.5 font-mono text-[11px] text-black/65 transition-colors hover:border-black hover:bg-[#f4d44d] hover:text-black"
          >
            {idea}
          </button>
        ))}
      </div>
      <label
        htmlFor="project-goal"
        className="mb-2 mt-8 flex items-baseline justify-between text-[11px] uppercase tracking-wide text-black/60"
      >
        <span>What do you want to fix with Uncoil?</span>
        <span className="normal-case tracking-normal text-black/45">Optional</span>
      </label>
      <textarea
        id="project-goal"
        value={goal}
        onChange={(event) => setGoal(event.target.value.slice(0, 500))}
        rows={2}
        maxLength={500}
        placeholder="e.g. my agent loops and burns money, and I can't see why"
        className="w-full resize-none border border-black bg-[#f3f2ed] px-4 py-3 font-mono text-sm text-black outline-none transition-colors placeholder:text-black/55 focus:bg-white focus:shadow-[4px_4px_0_#f4d44d]"
      />
      <div role="alert">{error ? <p className="mt-3 text-sm text-[#EF4444]">{error}</p> : null}</div>
      {needsVerification ? (
        <button
          type="button"
          onClick={() => void resendVerification()}
          disabled={verificationSent}
          className="mt-2 font-mono text-[12px] text-black underline underline-offset-4 disabled:no-underline disabled:text-black/55"
        >
          {verificationSent ? verificationSentMessage(sentTo) : "Send the confirmation email again"}
        </button>
      ) : null}

      <div className="mt-6 flex flex-wrap items-center gap-4">
        <Button
          type="submit"
          variant="default"
          disabled={!name.trim() || isCreating}
          className="h-12 px-6 uppercase"
        >
          {isCreating ? "Creating..." : "Create project →"}
        </Button>
        <button
          type="button"
          onClick={() => router.push("/dashboard")}
          className="h-10 font-mono text-[11px] text-black/60 transition-colors hover:text-black focus-visible:outline focus-visible:outline-1 focus-visible:outline-black/55"
        >
          Skip for now
        </button>
      </div>
    </form>
  );
}
