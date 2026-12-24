/**
 * The project whose setup page this browser last showed. The terminal sign-in opens in the same
 * browser and starts on it. It holds a project id only, and the sign-in page uses it only when the
 * signed-in person can open that project.
 */
const KEY = "uncoil.onboarding.setupProject";
const KEPT_MS = 24 * 60 * 60 * 1000;

export function rememberSetupProject(projectId: string, now = Date.now()) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ projectId, at: now }));
  } catch {
    // Storage can be blocked. The prompt still names the project.
  }
}

export function readSetupProject(now = Date.now()): string | null {
  try {
    const saved = JSON.parse(window.localStorage.getItem(KEY) ?? "null") as { projectId?: unknown; at?: unknown } | null;
    return typeof saved?.projectId === "string" && typeof saved.at === "number" && now - saved.at < KEPT_MS ? saved.projectId : null;
  } catch {
    return null;
  }
}
