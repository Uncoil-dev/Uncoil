import { hasOneTimeApiKey } from "./onboarding-client-state";
import { isSetupCheckRun } from "./onboarding-runs";

const PROJECT_ID_STORAGE_KEY = "uncoil.onboarding.projectId";
const LAST_PROJECT_STORAGE_KEY = "uncoil.lastProjectId";
const API_KEY_COPIED_STORAGE_KEY = "uncoil.onboarding.apiKeyCopied";

/** Step 3 for someone who chose their coding agent on the key page. */
export const CODING_AGENT_SETUP_PATH = "/onboarding/install?with=agent";

/** Step 3 for someone whose agents run on a voice platform. */
export const VOICE_SETUP_PATH = "/onboarding/install?with=voice";

/**
 * Which way to connect step 3 opens on. The coding agent prompt signs in and saves a key itself, so
 * someone who copied the key on the page before starts on the steps that use it, unless they chose another way there.
 */
export function startingSetupMethod(): "agent" | "manual" | "voice" {
  const chosen = new URLSearchParams(window.location.search).get("with");
  if (chosen === "agent" || chosen === "voice") return chosen;
  return hasOneTimeApiKey() && window.sessionStorage.getItem(API_KEY_COPIED_STORAGE_KEY) === "true" ? "manual" : "agent";
}

function readStoredProjectId() {
  return (
    window.sessionStorage.getItem(PROJECT_ID_STORAGE_KEY) ||
    window.localStorage.getItem(LAST_PROJECT_STORAGE_KEY) ||
    ""
  );
}

/**
 * The project onboarding works on: the one created in this tab, else the last
 * project opened, so a new tab on step 3 still listens for the right project.
 */
export function getStoredOnboardingProjectId() {
  if (typeof window === "undefined") return "";
  const id = readStoredProjectId();
  return id === "no-project" ? "" : id;
}

export function getOnboardingHref(projectId?: string) {
  if (typeof window === "undefined") {
    return "/onboarding/project";
  }

  const effectiveProjectId = projectId || readStoredProjectId();

  if (!effectiveProjectId || effectiveProjectId === "no-project") {
    return "/onboarding/project";
  }

  const hasCopiedKey =
    window.sessionStorage.getItem(API_KEY_COPIED_STORAGE_KEY) === "true";

  if (hasOneTimeApiKey() && !hasCopiedKey) {
    return "/onboarding/api-key";
  }

  return "/onboarding/install";
}

/** A project whose key has never sent data, for someone who has not chosen to skip setup or look around first. */
export function needsSetup(project: { apiKeyLastUsedAt: number | null; onboardingDismissedAt: number | null }, dismissedLocally: boolean) {
  return project.apiKeyLastUsedAt === null && project.onboardingDismissedAt === null && !dismissedLocally;
}

/** Where the dashboard opens a project: Tracing, or the setup guide while nothing has arrived and the person is an admin, who can connect it. */
export function homePathForProject(project: Parameters<typeof needsSetup>[0] & { _id: string }, dismissedLocally: boolean, canAdmin: boolean) {
  return `/dashboard/${project._id}/${canAdmin && needsSetup(project, dismissedLocally) ? "quickstart" : "tracing"}`;
}

/** Where "Continue setup" goes for a project's saved onboarding step. The old waiting page folds into the install step. */
export function continueSetupHref(
  projectId: string,
  step: string | null | undefined,
  runIds: readonly string[] = [],
) {
  if (!projectId) return "/onboarding/project";
  // A real run means setup is done, whatever step was saved; setup-check runs do not count.
  if (runIds.some((runId) => !isSetupCheckRun(runId))) return `/dashboard/${projectId}`;
  if (step === "api-key") return "/onboarding/api-key";
  if (step === "install" || step === "waiting") return "/onboarding/install";
  return `/dashboard/${projectId}/quickstart`;
}
