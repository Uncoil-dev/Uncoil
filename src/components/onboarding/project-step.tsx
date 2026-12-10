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

import { SetupPanel } from "@/components/onboarding/setup-page";
import { publishOnboardingDraft } from "@/components/onboarding/onboarding-draft";
import { setOneTimeApiKey } from "@/lib/onboarding-client-state";
import { ConvexAuthState } from "@/components/auth/convex-auth-state";
import { DomainJoinOffer } from "@/components/dashboard/domain-join";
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
      <div className="border border-[#1F242C] bg-[#0E1115] px-4 py-3 font-mono text-[13px] text-[#8B93A1]">
        Checking your sign-in...
      </div>
    );
  }

  if (!session) {
    return (
      <div className="border border-[#1F242C] bg-[#0E1115] px-5 py-5">
        <p className="font-mono text-[13px] text-[#E6E9EE]">Sign in to create a project.</p>
        <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2">
          <Link href={`/sign-in?redirect_url=${encodeURIComponent("/onboarding/project")}`} className="inline-flex min-h-11 items-center bg-[#f4d44d] px-5 font-mono text-[11px] uppercase tracking-[0.12em] text-[#090909] transition-colors hover:bg-[#fff4b5]">Sign in</Link>
          <Link href={`/sign-up?redirect_url=${encodeURIComponent("/onboarding/project")}`} className="inline-flex min-h-11 items-center font-mono text-[11px] uppercase tracking-[0.12em] text-[#E6E9EE] underline underline-offset-4 hover:no-underline">Create a free account</Link>
        </div>
      </div>
    );
  }

  if (auth.status === "error") return <ConvexAuthState mode="error" redirectPath="/onboarding/project" />;

  if (isConvexLoading || !isAuthenticated) {
    return (
      <div className="border border-[#1F242C] bg-[#0E1115] px-4 py-3 font-mono text-[13px] text-[#8B93A1]">
        Getting your workspace ready...
      </div>
    );
  }

  const field = "w-full border border-[#262C35] bg-[#0E1115] px-4 font-mono text-[#E6E9EE] outline-none transition-colors placeholder:text-[#6B7380] focus:border-[#f4d44d]";
  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,560px)_minmax(0,1fr)]">
    <form onSubmit={onSubmit}>
      <div className="mb-6 empty:hidden"><DomainJoinOffer /></div>
      <label
        htmlFor="project-name"
        className="mb-2 block text-[11px] uppercase tracking-wide text-[#8B93A1]"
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
        className={`h-12 text-base ${field}`}
      />
      <div className="mt-3 flex flex-wrap gap-2" aria-label="Name ideas">
        {["support-agent", "research-agent", "my-first-agent"].map((idea) => (
          <button
            key={idea}
            type="button"
            onClick={() => { setName(idea); publishOnboardingDraft({ name: idea }); }}
            className="border border-[#262C35] px-2.5 py-1.5 font-mono text-[11px] text-[#B8BEC9] transition-colors hover:border-[#f4d44d] hover:text-[#E6E9EE]"
          >
            {idea}
          </button>
        ))}
      </div>
      <label
        htmlFor="project-goal"
        className="mb-2 mt-8 flex items-baseline justify-between text-[11px] uppercase tracking-wide text-[#8B93A1]"
      >
        <span>What do you want to fix with Uncoil?</span>
        <span className="normal-case tracking-normal text-[#6B7380]">Optional</span>
      </label>
      <textarea
        id="project-goal"
        value={goal}
        onChange={(event) => setGoal(event.target.value.slice(0, 500))}
        rows={3}
        maxLength={500}
        placeholder="e.g. my agent loops and burns money, and I can't see why"
        className={`resize-none py-3 text-sm ${field}`}
      />
      <div role="alert">{error ? <p className="mt-3 text-sm text-[#FF8A8A]">{error}</p> : null}</div>
      {needsVerification ? (
        <button
          type="button"
          onClick={() => void resendVerification()}
          disabled={verificationSent}
          className="mt-2 font-mono text-[12px] text-[#E6E9EE] underline underline-offset-4 disabled:text-[#8B93A1] disabled:no-underline"
        >
          {verificationSent ? verificationSentMessage(sentTo) : "Send the confirmation email again"}
        </button>
      ) : null}

      <div className="mt-6 flex flex-wrap items-center gap-4">
        <Button
          type="submit"
          variant="default"
          disabled={!name.trim() || isCreating}
          className="h-11 rounded-none bg-[#f4d44d] px-6 uppercase text-[#090909] hover:bg-[#fff4b5]"
        >
          {isCreating ? "Creating..." : "Create project →"}
        </Button>
        <button
          type="button"
          onClick={() => router.push("/dashboard")}
          className="h-10 font-mono text-[11px] text-[#8B93A1] transition-colors hover:text-[#E6E9EE] focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#f4d44d]"
        >
          Skip for now
        </button>
      </div>
    </form>
    <SetupPanel title="What happens next" className="self-start">
      <ol className="space-y-4 font-sans text-[13px] leading-5 text-[#B8BEC9]">
        <li><span className="font-mono text-[#f4d44d]">1</span> Uncoil makes a project and one API key for it.</li>
        <li><span className="font-mono text-[#f4d44d]">2</span> You copy the key once and add it to your agent&apos;s environment.</li>
        <li><span className="font-mono text-[#f4d44d]">3</span> You run your agent once, and the first run shows up here.</li>
      </ol>
    </SetupPanel>
    </div>
  );
}
