import { hasOneTimeApiKey } from "@/lib/onboarding-client-state";
import { isSetupCheckRun } from "@/lib/onboarding-runs";

const PROJECT_ID_STORAGE_KEY = "uncoil.onboarding.projectId";
const LAST_PROJECT_STORAGE_KEY = "uncoil.lastProjectId";
const API_KEY_COPIED_STORAGE_KEY = "uncoil.onboarding.apiKeyCopied";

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
