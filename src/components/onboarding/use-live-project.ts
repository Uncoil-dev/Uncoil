"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { captureAnalytics } from "@/lib/analytics";
import { authClient } from "@/lib/auth-client";
import { setTemporaryTitle } from "@/lib/document-title";
import { claimFirstTrace, clearOneTimeApiKey, oneTimeKeyMatches, secondsSinceSignup } from "@/lib/onboarding-client-state";
import { getStoredOnboardingProjectId } from "@/lib/onboarding-navigation";
import { firstTraceProperties, latestAgentRun } from "@/lib/onboarding-runs";
import { getDeploymentRegion, getUncoilRegion } from "@/lib/regions";
import { rememberSetupProject } from "@/lib/setup-project";
import { readCloudHealth, sendTestRun, type CloudHealth } from "@/components/onboarding/connection-check";
import { useRunDetails } from "@/components/onboarding/first-failure";
import { countsFirstRun, liveState, shownRun, type Probe, type SetupTab } from "@/components/onboarding/live-state";
import { supportMailto } from "@/components/onboarding/waiting-links";

/** How often the page asks again whether Uncoil itself is up. */
const HEALTH_RECHECK_MS = 30_000;
/** How long a run may still be going before the left column says it is in. A quick failure ends before this. */
const SETTLE_MS = 5000;

function useOnline() {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => { window.removeEventListener("online", update); window.removeEventListener("offline", update); };
  }, []);
  return online;
}

/** Whether Uncoil is up. One missed answer is common on a laptop that just woke, so it takes two in a row to say so. */
function useCloudHealth(): CloudHealth {
  const [health, setHealth] = useState<CloudHealth>("checking");
  useEffect(() => {
    let live = true;
    let missed = 0;
    const check = () => void readCloudHealth().then((next) => {
      if (!live) return;
      missed = next === "unreachable" ? missed + 1 : 0;
      if (missed !== 1) setHealth(next);
    });
    check();
    const id = window.setInterval(check, HEALTH_RECHECK_MS);
    return () => { live = false; window.clearInterval(id); };
  }, []);
  return health;
}

/**
 * Everything both setup pages know about a project while it is being connected, live.
 * `ownPage` is the page people go through after signing up. The one inside the dashboard also opens for projects that
 * already have runs, so there only a first run that arrives while the page is open changes the page.
 */
export function useLiveProject(projectId: string, { apiKey: handedKey = "", ownPage }: { apiKey?: string; ownPage: boolean }) {
  const args = projectId ? { projectId: projectId as Id<"projects"> } : "skip";
  const project = useQuery(api.projects.getProjectById, args);
  const access = useQuery(api.projects.myAccess, args);
  const runs = useQuery(api.agentRuns.listByProject, args);
  const updateProgress = useMutation(api.projects.updateOnboardingProgress);
  const { data: session } = authClient.useSession();
  const region = getUncoilRegion(getDeploymentRegion());
  const online = useOnline();
  const health = useCloudHealth();

  // Someone may have replaced the project key on the API keys page. Forget the old one, so nothing offers to copy or test a dead key.
  const keyReplaced = !oneTimeKeyMatches(handedKey, project?.apiKeyLast4);
  const apiKey = keyReplaced ? "" : handedKey;
  useEffect(() => { if (keyReplaced) clearOneTimeApiKey(); }, [keyReplaced]);

  const [openedAt] = useState(() => Date.now());
  const [now, setNow] = useState(openedAt);
  const [tab, setTab] = useState<SetupTab>("agent");
  const [copiedAt, setCopiedAt] = useState<number | null>(null);
  const [probe, setProbe] = useState<Probe>({ state: "idle" });

  const run = useMemo(() => shownRun(runs ?? []), [runs]);
  // The newest agent run, ended or not: the finishing work starts the moment there is one.
  const firstSeen = useMemo(() => latestAgentRun(runs ?? []), [runs]);

  // Settled once, from the first answer about this project's runs.
  const [hadRuns, setHadRuns] = useState<boolean>();
  if (hadRuns === undefined && project && runs) setHadRuns(firstSeen !== null);
  const connectedBefore = !ownPage && hadRuns === true;

  const [seenAt, setSeenAt] = useState<number>();
  if (run && seenAt === undefined) setSeenAt(now);
  const settled = !connectedBefore && run !== null && (run.status !== "running" || now - (seenAt ?? now) >= SETTLE_MS);

  const ended = run !== null && run.status !== "running";
  useEffect(() => {
    if (ended) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [ended]);

  const details = useRunDetails(project ? projectId : "", run);

  useEffect(() => { if (projectId) rememberSetupProject(projectId); }, [projectId]);

  const step = project?.onboardingStep;
  const canAdmin = access?.canAdmin === true;
  const finishes = countsFirstRun({ ownPage, hadRuns, canAdmin });
  const captured = useRef(false);
  useEffect(() => {
    if (!firstSeen || !project || !finishes || captured.current) return;
    captured.current = true;
    // The key has done its job. Do not leave it in session storage.
    if (getStoredOnboardingProjectId() === projectId) clearOneTimeApiKey();
    // Someone coming back to a project that already has a run should not trigger the first run email again.
    if (step === "success" || !claimFirstTrace(projectId)) return;
    void updateProgress({ projectId: projectId as Id<"projects">, step: "success" }).catch(() => undefined);
    void fetch("/api/lifecycle/first-trace", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ projectId, runId: firstSeen.runId }) }).catch(() => undefined);
    captureAnalytics("first_trace_received", firstTraceProperties({
      elapsedSeconds: Math.max(0, Math.floor((Date.now() - openedAt) / 1000)),
      secondsSinceSignup: secondsSinceSignup(session?.user.createdAt),
      probeAccepted: probe.state === "accepted",
      region: region.id,
    }));
  }, [firstSeen, project, finishes, step, projectId, openedAt, probe.state, region.id, session?.user.createdAt, updateProgress]);

  // Tell the server someone is waiting here, so the dashboard can send them back.
  const savedStep = useRef(false);
  useEffect(() => {
    if (!ownPage || !project || !runs || firstSeen || step === "success" || savedStep.current) return;
    savedStep.current = true;
    void updateProgress({ projectId: projectId as Id<"projects">, step: "waiting" }).catch(() => undefined);
  }, [ownPage, project, runs, firstSeen, step, projectId, updateProgress]);

  // People watching their terminal notice the tab change when the first run lands.
  const failed = run?.status === "failed";
  useEffect(() => {
    if (!settled) return;
    return setTemporaryTitle(document, failed ? "Your agent failed · Uncoil" : "First run in · Uncoil");
  }, [settled, failed]);

  async function sendTest() {
    if (!apiKey || probe.state === "sending") return;
    setProbe({ state: "sending" });
    try {
      await sendTestRun(apiKey);
      setProbe({ state: "accepted" });
      captureAnalytics("onboarding_probe_accepted", { region: region.id });
    } catch (error) {
      const message = error instanceof Error ? error.message : "The test run could not be sent.";
      setProbe({ state: "failed", message });
      captureAnalytics("onboarding_probe_failed", { region: region.id, error: message.slice(0, 120) });
    }
  }

  const state = liveState({
    now, openedAt, projectCreatedAt: project?.createdAt, runs: runs ?? [], run, connectedBefore,
    keyUsedAt: project?.apiKeyLastUsedAt, keyPaused: project?.apiKeyStatus === "paused",
    hasKey: Boolean(apiKey), online, health, tab, copiedAt, probe,
  });

  const runHref = run ? `/dashboard/${projectId}/runs/${encodeURIComponent(run.runId)}` : "";
  return {
    /** Undefined while loading, null when this account cannot see the project. */
    project, run, settled, details,
    window: {
      state,
      steps: details.steps,
      failedId: details.failure?.stepId,
      links: { keysHref: `/dashboard/${projectId}/api-keys`, supportHref: supportMailto(projectId, region.shortName), runHref, openRunHref: connectedBefore ? runHref : undefined },
      onSendTest: () => void sendTest(),
    },
    connect: {
      projectId,
      projectName: project?.name,
      apiKey,
      sdk: project?.onboardingSdk ?? null,
      tab,
      onTab: setTab,
      onPickSdk: (sdk: "python" | "typescript") => { if (projectId) void updateProgress({ projectId: projectId as Id<"projects">, sdk }).catch(() => undefined); },
      onCopied: () => setCopiedAt(Date.now()),
    },
  };
}
