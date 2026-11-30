const SAFE_ID = /^[A-Za-z0-9_-]{1,128}$/;

type QueryValue = string | string[] | undefined;

// Where the retired onboarding success screen sends people: straight to the
// first run when both ids are plain identifiers, to the project's tracing page
// when only the project id is usable (the install step reads the project from
// session storage, which a link opened elsewhere does not have), otherwise back
// to the install step. Anything else in the query never reaches the redirect path.
export function onboardingSuccessTarget(projectId: QueryValue, runId: QueryValue): string {
  if (typeof projectId !== "string" || !SAFE_ID.test(projectId)) return "/onboarding/install";
  if (typeof runId === "string" && SAFE_ID.test(runId)) {
    return `/dashboard/${projectId}/runs/${runId}`;
  }
  return `/dashboard/${projectId}/tracing`;
}

// Where the retired waiting screen sends people: the project's tracing page
// when the link names a usable project id (a link opened in another browser has
// no session storage for the install step to read it from), otherwise the
// install step.
export function onboardingWaitingTarget(projectId: QueryValue): string {
  if (typeof projectId === "string" && SAFE_ID.test(projectId)) {
    return `/dashboard/${projectId}/tracing`;
  }
  return "/onboarding/install";
}
