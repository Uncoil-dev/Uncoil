export const OPENROUTER_COOKIE = "uncoil_openrouter_pkce";

export function openRouterPaths(projectId: string) {
  const id = encodeURIComponent(projectId);
  const base = `/api/projects/${id}/llm-connections/openrouter`;
  return { base, callback: `${base}/callback`, settings: `/dashboard/${id}/settings?tab=LLM%20Connections` };
}
