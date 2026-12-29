"use client";

import { Suspense, useEffect, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import { authClient } from "@/lib/auth-client";
import { useMutation } from "convex/react";
import { api } from "convex/_generated/api";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, RefreshCw } from "lucide-react";
import { captureAnalytics } from "@/lib/analytics";
import { firstName } from "@/lib/first-name";
import { MAX_PROJECT_NAME_LENGTH, projectCreateError, projectNameError, type ProjectCreateFailure } from "@/lib/project-errors";

import { hasOneTimeApiKey, setOneTimeApiKey, subscribeToOneTimeApiKey } from "@/lib/onboarding-client-state";
import { LiveWindow } from "@/components/onboarding/live-window";
import { NAME_STATE } from "@/components/onboarding/live-state";
import { OnboardingEscapeLink } from "@/components/onboarding/onboarding-escape-link";
import { ActionBar, ActionLink, SETUP_BOX, SETUP_LINK, SetupColumns, SetupFrame, SetupHeading } from "@/components/onboarding/setup-frame";
import { DomainJoinOffer } from "@/components/dashboard/domain-join";
import { useConvexAuthReadiness } from "@/hooks/use-convex-auth-readiness";
import { queuedSubmitAction, verificationSentMessage } from "@/components/onboarding/project-step-queue";

const PROJECT_ID_STORAGE_KEY = "uncoil.onboarding.projectId";
const PROJECT_NAME_STORAGE_KEY = "uncoil.onboarding.projectName";
const LAST_PROJECT_STORAGE_KEY = "uncoil.lastProjectId";
const isPostHogConfigured = Boolean(
  process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN &&
    process.env.NEXT_PUBLIC_POSTHOG_HOST,
);

const RETURN_HERE = encodeURIComponent("/onboarding/project");

/** The project this tab made whose key was never used, for someone who came back here with the browser's Back button. */
function unusedProjectName() {
  return hasOneTimeApiKey() ? window.sessionStorage.getItem(PROJECT_NAME_STORAGE_KEY) ?? "" : "";
}

/** The first setup page: one name, with the live window that the next page fills. */
export function ProjectStep() {
  const router = useRouter();
  const { data: session, isPending: isSessionPending } = authClient.useSession();
  const auth = useConvexAuthReadiness();
  const isConvexLoading = auth.status === "loading";
  const isAuthenticated = auth.isAuthenticated;
  const createProject = useMutation(api.projects.createProject);
  const saveAnswer = useMutation(api.onboardingAnswers.submit);
  const [goal, setGoal] = useState("");
  // A ready name lets people press Enter straight away. It is selected on focus, so typing replaces it.
  const [name, setName] = useState("my-first-agent");
  const [error, setError] = useState("");
  const [hint, setHint] = useState<ProjectCreateFailure["hint"]>();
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
      router.push(`/sign-in?redirect_url=${RETURN_HERE}`);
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
    setHint(undefined);
    try {
      const result = await createProject({ name: trimmed });
      // Optional and best effort: a failed save never blocks the project.
      if (goal.trim()) void saveAnswer({ answer: goal.trim() }).catch(() => undefined);
      if (isPostHogConfigured) {
        captureAnalytics("project_created", { creation_flow: "onboarding" });
      }
      setOneTimeApiKey(result.plaintextApiKey);
      window.sessionStorage.setItem(PROJECT_ID_STORAGE_KEY, result.projectId);
      window.sessionStorage.setItem(PROJECT_NAME_STORAGE_KEY, result.name);
      window.localStorage.setItem(LAST_PROJECT_STORAGE_KEY, result.projectId);
      router.push("/onboarding/install");
    } catch (err) {
      const failure = projectCreateError(err);
      setNeedsVerification(failure.code === "email_not_verified");
      setError(failure.message);
      setHint(failure.hint);
      // After a success the page stays locked until the next one opens.
      setIsCreating(false);
    }
  }

  useEffect(() => {
    if (auth.status === "loading") return;
    readyWaiter.current?.(auth.status);
    readyWaiter.current = null;
  }, [auth.status]);

  // On a computer people can type or press Enter at once. On a phone the keyboard would cover the button.
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (window.matchMedia("(min-width: 1024px)").matches && document.activeElement === document.body) input.current?.focus();
  }, []);

  const madeBefore = useSyncExternalStore(subscribeToOneTimeApiKey, unusedProjectName, () => "");

  const box = `${SETUP_BOX} mt-[22px] shrink-0`;
  const field = "w-full border-2 border-[#ECEAE3]/40 bg-[#090909] px-4 font-mono text-[#ECEAE3] outline-none transition-colors placeholder:text-[#ECEAE3]/55 focus:border-[#f4d44d]";
  const hello = firstName(session?.user.name) ? `Hi ${firstName(session?.user.name)}. ` : "";
  let left: ReactNode;
  if (!isSessionPending && !session) {
    left = (
      <>
        <SetupHeading title="Sign in first" line="Your project belongs to an account." />
        <div className={box}>
          <ActionLink href={`/sign-in?redirect_url=${RETURN_HERE}`} title="Sign in" icon={<ArrowRight />} />
        </div>
        <p className="mt-2"><Link href={`/sign-up?redirect_url=${RETURN_HERE}`} className={`${SETUP_LINK} underline underline-offset-4`}>Create a free account</Link></p>
      </>
    );
  } else if (auth.status === "error") {
    left = (
      <>
        <SetupHeading title="Name your project" line={`${hello}One project per agent. You can rename it later.`} />
        <div className={box}>
          <p role="alert" className="px-6 py-6 text-[16px] leading-6">Your workspace did not load.</p>
          <ActionBar onClick={() => window.location.reload()} title="Reload" icon={<RefreshCw />} />
        </div>
        <p className="mt-2"><Link href={`/sign-in?redirect_url=${RETURN_HERE}`} className={`${SETUP_LINK} underline underline-offset-4`}>Sign in again</Link></p>
      </>
    );
  } else {
    left = (
      <>
        <SetupHeading title="Name your project" line={`${hello}One project per agent. You can rename it later.`} />
        {isAuthenticated ? <div className="mt-[22px] empty:hidden"><DomainJoinOffer /></div> : null}
        {madeBefore && !isCreating ? (
          <p className="mt-3 text-[14px] leading-5 text-[#ECEAE3]/70 [overflow-wrap:anywhere]">
            You already made {madeBefore}. <Link href="/onboarding/install" className="underline underline-offset-4 outline-none !text-[#ECEAE3] hover:!text-[#f4d44d] focus-visible:outline-2 focus-visible:outline-[#f4d44d]">Keep connecting it</Link>
          </p>
        ) : null}
        <form onSubmit={onSubmit} className={box}>
          <div className="px-6 pb-2 pt-[22px]">
            <label htmlFor="project-name" className="block font-mono text-[11px] font-medium uppercase leading-none tracking-[0.14em] text-[#ECEAE3]/70">Project name</label>
            <input
              ref={input}
              id="project-name"
              value={name}
              maxLength={MAX_PROJECT_NAME_LENGTH}
              disabled={isCreating}
              aria-invalid={Boolean(error) || undefined}
              aria-describedby="project-error"
              onFocus={(event) => event.currentTarget.select()}
              onChange={(event) => setName(event.target.value)}
              className={`mt-3 h-[60px] text-[20px] disabled:opacity-70 ${field}`}
            />
            <div id="project-error" role="alert">{error ? <p className="mt-3 text-[14px] leading-5 text-[#FF8A8A]">{error}{hint ? <> <Link href={hint.href} className="!text-[#ECEAE3] underline underline-offset-4">{hint.label}</Link></> : null}</p> : null}</div>
            {needsVerification ? (
              <button
                type="button"
                onClick={() => void resendVerification()}
                disabled={verificationSent}
                className="inline-flex min-h-11 items-center text-left text-[14px] leading-5 !text-[#ECEAE3] underline underline-offset-4 outline-none focus-visible:outline-2 focus-visible:outline-[#f4d44d] disabled:!text-[#ECEAE3]/70 disabled:no-underline"
              >
                {verificationSent ? verificationSentMessage(sentTo) : "Send the confirmation email again"}
              </button>
            ) : null}
            <details className="group mt-1.5">
              <summary className="flex min-h-11 cursor-pointer list-none items-center font-mono text-[12px] text-[#ECEAE3]/55 outline-none transition-colors hover:text-[#ECEAE3] focus-visible:outline-2 focus-visible:outline-[#f4d44d] [&::-webkit-details-marker]:hidden">
                <span className="group-open:hidden">+ Tell us what you want to fix (optional)</span>
                <span className="hidden group-open:inline">What do you want to fix with Uncoil? (optional)</span>
              </summary>
              <textarea
                id="project-goal"
                aria-label="What do you want to fix with Uncoil?"
                value={goal}
                onChange={(event) => setGoal(event.target.value.slice(0, 500))}
                rows={3}
                maxLength={500}
                placeholder="e.g. my agent loops and burns money, and I can't see why"
                className={`mb-3 block resize-none py-3 text-[16px] leading-6 @min-[940px]:text-[14px] @min-[940px]:leading-5 ${field}`}
              />
            </details>
          </div>
          <ActionBar type="submit" disabled={isCreating} title={isCreating ? "Creating..." : "Create project"} note="Or just press Enter." noteOnlyWide icon={<ArrowRight />} />
        </form>
      </>
    );
  }

  return (
    <SetupFrame exit={<Suspense fallback={null}><OnboardingEscapeLink /></Suspense>}>
      <SetupColumns left={left} right={<LiveWindow name={name.trim() || "your-project"} state={NAME_STATE} />} />
    </SetupFrame>
  );
}
