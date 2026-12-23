"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { captureAnalytics } from "@/lib/analytics";
import { authClient } from "@/lib/auth-client";

import { QuickstartGuide, type Method } from "@/components/dashboard/quickstart-guide";
import { ConnectionCheck, type ProbeState } from "@/components/onboarding/connection-check";
import { EmailSetupCard } from "@/components/onboarding/email-setup-card";
import { useFirstFailure } from "@/components/onboarding/first-failure";
import { FirstRunPanel } from "@/components/onboarding/first-run-panel";
import { WaitingChecklist, WaitingLinks } from "@/components/onboarding/waiting-links";
import { publishOnboardingDraft } from "@/components/onboarding/onboarding-draft";
import { clearOneTimeApiKey, getOneTimeApiKey, oneTimeKeyMatches, secondsSinceSignup } from "@/lib/onboarding-client-state";
import { getStoredOnboardingProjectId, startingSetupMethod } from "@/lib/onboarding-navigation";
import { firstTraceProperties, latestAgentRun } from "@/lib/onboarding-runs";
import { getDeploymentRegion, getUncoilRegion } from "@/lib/regions";
import { setTemporaryTitle } from "@/lib/document-title";

const PROJECT_NAME_STORAGE_KEY = "uncoil.onboarding.projectName";
const INSTALL_READY_STORAGE_KEY = "uncoil.onboarding.installReady";
const FALLBACK_PROJECT_NAME = "your-project";

export function InstallStep() {
  const updateProgress = useMutation(api.projects.updateOnboardingProgress);
  const [elapsed, setElapsed] = useState(0);
  const [probeState, setProbeState] = useState<ProbeState>("idle");
  const [projectId, setProjectId] = useState("");
  const [fallbackName, setFallbackName] = useState(FALLBACK_PROJECT_NAME);
  const [apiKey, setApiKey] = useState("");
  const [startOn, setStartOn] = useState<ReturnType<typeof startingSetupMethod>>("agent");
  // Follows the choice in the guide.
  const [method, setMethod] = useState<Method | null>(null);
  const capturedFirstTrace = useRef(false);
  const { data: session } = authClient.useSession();
  const region = getUncoilRegion(getDeploymentRegion());

  // Session storage is only readable after mount.
  useEffect(() => {
    const id = window.setTimeout(() => {
      setProjectId(getStoredOnboardingProjectId());
      setFallbackName(window.sessionStorage.getItem(PROJECT_NAME_STORAGE_KEY) ?? FALLBACK_PROJECT_NAME);
      setApiKey(getOneTimeApiKey());
      setStartOn(startingSetupMethod());
      window.sessionStorage.setItem(INSTALL_READY_STORAGE_KEY, "true");
    }, 0);
    return () => window.clearTimeout(id);
  }, []);

  const onboardingState = useQuery(
    api.agentRuns.getProjectOnboardingState,
    projectId ? { projectId: projectId as Id<"projects"> } : "skip",
  );
  const recentRuns = useQuery(
    api.agentRuns.listByProject,
    projectId ? { projectId: projectId as Id<"projects"> } : "skip",
  );
  // The built-in test span and the SDK setup check are real runs, so they must never count as "your agent connected".
  const realFirstRun = useMemo(() => latestAgentRun(recentRuns ?? []), [recentRuns]);

  const failure = useFirstFailure(projectId, realFirstRun);

  // The page can be left open for a while. Count only until the run lands.
  useEffect(() => {
    if (realFirstRun) return;
    const id = window.setInterval(() => setElapsed((value) => value + 1), 1000);
    return () => window.clearInterval(id);
  }, [realFirstRun]);

  useEffect(() => {
    if (!realFirstRun || !projectId || !onboardingState || capturedFirstTrace.current) return;
    capturedFirstTrace.current = true;
    // The key has done its job. Do not leave it in session storage.
    clearOneTimeApiKey();
    // Someone coming back to a project that already has a run should not trigger the welcome email again.
    if (onboardingState.onboardingStep === "success") return;
    void updateProgress({ projectId: projectId as Id<"projects">, step: "success" });
    void fetch("/api/lifecycle/first-trace", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ projectId: onboardingState.projectId, runId: realFirstRun.runId }) }).catch(() => undefined);
    captureAnalytics("first_trace_received", firstTraceProperties({
      elapsedSeconds: elapsed,
      secondsSinceSignup: secondsSinceSignup(session?.user.createdAt),
      probeAccepted: probeState === "accepted",
      region: region.id,
    }));
  }, [elapsed, onboardingState, projectId, realFirstRun, probeState, region.id, session?.user.createdAt, updateProgress]);

  // Tell the server we reached this step, so the dashboard can send people back here.
  const savedStep = useRef(false);
  useEffect(() => {
    if (!projectId || !onboardingState || realFirstRun || onboardingState.onboardingStep === "success" || savedStep.current) return;
    savedStep.current = true;
    void updateProgress({ projectId: projectId as Id<"projects">, step: "waiting" });
  }, [projectId, onboardingState, realFirstRun, updateProgress]);

  // Someone may have replaced the project key on the API keys page, so the key this page was handed no longer works. Forget it, so nothing offers to copy or test a dead key.
  const keyReplaced = !oneTimeKeyMatches(apiKey, onboardingState?.apiKeyLast4);
  const liveKey = keyReplaced ? "" : apiKey;
  useEffect(() => {
    if (keyReplaced) clearOneTimeApiKey();
  }, [keyReplaced]);

  const projectName = onboardingState?.projectName ?? fallbackName;
  const keyDisplay =
    onboardingState?.apiKeyPrefix && onboardingState.apiKeyLast4
      ? `${onboardingState.apiKeyPrefix}...${onboardingState.apiKeyLast4}`
      : apiKey
        ? `uncoil_sk_live_...${apiKey.slice(-4)}`
        : "uncoil_sk_live_...";
  const arrived = realFirstRun !== null;

  // The page header, step ticks and scene follow this. Leaving the page clears it, so setting up another project starts fresh.
  useEffect(() => {
    publishOnboardingDraft({ arrived });
    return () => publishOnboardingDraft({ arrived: false });
  }, [arrived]);

  // People watching their terminal notice the tab change when the first run lands.
  useEffect(() => {
    if (!arrived) return;
    return setTemporaryTitle(document, realFirstRun?.status === "failed" ? "Your agent failed · Uncoil" : "First run in · Uncoil");
  }, [arrived, realFirstRun?.status]);

  const projectReady = !projectId || onboardingState === null ? "fail" : onboardingState === undefined ? "checking" : "pass";

  const voice = projectId !== "" && (method ?? startOn) === "voice";
  // The setup email, the connection test and the usual causes are about code and .env files. A phone agent has neither, and its first call takes minutes to arrive.
  const listening = (
    <>
      <FirstRunPanel projectName={projectName} projectId={projectId} keyDisplay={keyDisplay} elapsed={elapsed} run={realFirstRun} probeState={probeState} voice={voice} />
      {voice ? null : <ConnectionCheck apiKey={liveKey} projectReady={projectReady} elapsed={elapsed} probeState={probeState} onProbeState={setProbeState} />}
      {!projectId ? (
        <div className="border border-[#1F242C] bg-[#0E1115] p-4 font-sans text-[13px] leading-5 text-[#8B93A1]">
          Project context is no longer available in this browser session. Create a project again to listen for your first run.
        </div>
      ) : null}
      {voice ? null : <WaitingChecklist elapsed={elapsed} />}
      <WaitingLinks elapsed={elapsed} projectId={projectId} />
    </>
  );

  if (arrived) {
    return <FirstRunPanel projectName={projectName} projectId={projectId} keyDisplay={keyDisplay} elapsed={elapsed} run={realFirstRun} failure={failure} probeState={probeState} />;
  }
  return projectId ? (
    <>
      {voice ? null : <EmailSetupCard projectId={projectId} lang={onboardingState?.onboardingSdk === "typescript" ? "typescript" : "python"} />}
      <QuickstartGuide projectId={projectId} apiKey={liveKey} startOn={startOn} onMethod={setMethod} aside={listening} />
    </>
  ) : (
    <div className="max-w-xl space-y-4">{listening}</div>
  );
}
