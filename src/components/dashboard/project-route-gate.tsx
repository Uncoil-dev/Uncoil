"use client";

import { markColdLoad } from "./cold-load-marks";
import { BrandLoader } from "@/components/brand/brand-loader";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useQuery } from "convex/react";
import { useRouter } from "next/navigation";

import { api } from "convex/_generated/api";
import { useAuthIdentity } from "@/components/auth/auth-identity";
import { authClient } from "@/lib/auth-client";
import { projectGateState, projectVisit, shouldForgetLastProject, workspaceStep, type ProjectGateMemory } from "@/lib/project-gate-state";
import { ConvexAuthState } from "@/components/auth/convex-auth-state";
import { useConvexAuthReadiness } from "@/hooks/use-convex-auth-readiness";

const LAST_PROJECT_STORAGE_KEY = "uncoil.lastProjectId";
const PROJECT_ID_STORAGE_KEY = "uncoil.onboarding.projectId";
/** How long a switch may take before the page stops waiting for it. */
const SWITCH_TIMEOUT_MS = 10_000;

/** Makes the project's workspace the active one. The page follows when the new sign-in token arrives. */
async function openWorkspace(projectId: string, organizationId: string) {
  const stopWaiting = () => {
    const visit = projectVisit.read();
    if (visit?.projectId === projectId && visit.switching) projectVisit.set({ projectId, opened: true, switching: false });
  };
  projectVisit.set({ projectId, opened: true, switching: true });
  window.setTimeout(stopWaiting, SWITCH_TIMEOUT_MS);
  const failed = await authClient.organization.setActive({ organizationId }).then((result) => Boolean(result.error), () => true);
  if (failed) stopWaiting();
  return !failed;
}

/** For a tab whose idea of the active workspace may be out of date. Reading the session first renews the token cookie the reload uses. */
async function switchAndReload(projectId: string, organizationId: string) {
  if (!(await openWorkspace(projectId, organizationId))) return;
  await authClient.getSession();
  window.location.reload();
}

export function ProjectRouteGate({
  projectId,
  children,
}: {
  projectId: string;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const auth = useConvexAuthReadiness();
  const isAuthenticated = auth.isAuthenticated;
  const serverState = useQuery(
    api.projects.getProjectRouteState,
    isAuthenticated ? { projectId } : "skip",
  );

  const visit = useSyncExternalStore(projectVisit.subscribe, projectVisit.read, () => null);
  const step = workspaceStep(serverState, projectId, visit);
  const workspaceId = serverState?.workspaceId;
  // Until its workspace is active the project counts as still loading, also for its creator, who could open it anyway.
  const routeState = step === "switch" || step === "wait" ? undefined : serverState;

  useEffect(() => {
    if (step === "switch" && workspaceId) void openWorkspace(projectId, workspaceId);
    else if (step === "none" && serverState?.status === "ready") projectVisit.set({ projectId, opened: true, switching: false });
  }, [step, workspaceId, projectId, serverState?.status]);

  // Leaving the project ends the visit. Mounting again after a switch does not, so the address decides.
  useEffect(() => () => {
    window.setTimeout(() => {
      if (projectVisit.read()?.projectId === projectId && window.location.pathname.split("/")[2] !== projectId) projectVisit.set(null);
    }, 0);
  }, [projectId]);

  const identity = useAuthIdentity();
  const [memory, setMemory] = useState<ProjectGateMemory>(null);
  const gate = projectGateState(memory, { projectId, identity, auth: auth.status, route: routeState });
  // Adjust before committing children, so a scope change cannot briefly display the previous project/account.
  if (gate.memory !== memory) setMemory(gate.memory);

  useEffect(() => {
    if (auth.status === "loading") markColdLoad("waiting-for-auth");
    if (routeState?.status === "ready") markColdLoad("project-ready");
  }, [auth.status, routeState?.status]);

  useEffect(() => {
    if (auth.status === "unauthenticated" || routeState?.status === "unauthenticated") {
      const returnPath = `${window.location.pathname}${window.location.search}`;
      router.replace(`/sign-in?redirect_url=${encodeURIComponent(returnPath)}`);
      return;
    }

    if (!routeState) return;

    if (routeState.status === "ready" && routeState.projectId) {
      window.localStorage.setItem(LAST_PROJECT_STORAGE_KEY, routeState.projectId);
      window.sessionStorage.setItem(PROJECT_ID_STORAGE_KEY, routeState.projectId);
      return;
    }

    if (!routeState.workspaceId && (routeState.status === "no_projects" || routeState.status === "not_found")) {
      if (shouldForgetLastProject(window.localStorage.getItem(LAST_PROJECT_STORAGE_KEY), projectId, routeState.status)) {
        window.localStorage.removeItem(LAST_PROJECT_STORAGE_KEY);
      }
      window.sessionStorage.removeItem(PROJECT_ID_STORAGE_KEY);
    }
  }, [auth.status, isAuthenticated, projectId, routeState, router]);

  if (auth.status === "error") {
    const returnPath =
      typeof window === "undefined"
        ? `/dashboard/${projectId}`
        : `${window.location.pathname}${window.location.search}`;
    return <ConvexAuthState mode="error" redirectPath={returnPath} />;
  }

  if (gate.show) return <>{children}</>;

  if (auth.status === "loading" || !isAuthenticated || routeState === undefined || routeState.status === "unauthenticated" || !identity) {
    return <BrandLoader label="Loading project" />;
  }

  if (step === "ask" && workspaceId) {
    return (
      <RouteStatePanel
        title="In another workspace"
        description="This project belongs to a workspace you are in, but another workspace is open now."
        actionLabel="Switch and open project"
        onAction={() => void switchAndReload(projectId, workspaceId)}
      />
    );
  }

  if (routeState.status === "no_projects") {
    return (
      <RouteStatePanel
        title="No project selected"
        description="Create a project before opening project-specific settings, traces, or reports."
        actionLabel="Open dashboard home"
        actionHref="/dashboard"
      />
    );
  }

  if (routeState.status === "not_found") {
    return (
      <RouteStatePanel
        title="Project not found"
        description="This project may have been removed or you may not have access to it."
        actionLabel="Return to dashboard"
        actionHref="/dashboard"
      />
    );
  }

  return null;
}

function RouteStatePanel({
  title,
  description,
  actionLabel,
  actionHref,
  onAction,
}: {
  title: string;
  description: string;
  actionLabel: string;
  actionHref?: string;
  onAction?: () => void;
}) {
  const action = "mt-6 inline-flex border border-black bg-black px-4 py-2 font-mono text-[10px] uppercase tracking-widest text-white transition-colors hover:bg-white hover:text-black";
  return (
    <div className="px-6 py-6">
      <div className="max-w-xl border border-black/15 bg-white p-6">
        <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-black/45">
          Dashboard state
        </p>
        <h1 className="mt-3 font-mono text-xl uppercase tracking-tight text-black">
          {title}
        </h1>
        <p className="mt-3 font-sans text-sm leading-6 text-black/60">
          {description}
        </p>
        {onAction
          ? <button type="button" onClick={onAction} className={action}>{actionLabel}</button>
          : <a href={actionHref} className={action}>{actionLabel}</a>}
      </div>
    </div>
  );
}
