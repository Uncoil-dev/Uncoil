/**
 * Deletes a project through the server route, which stops its subscriptions and clears its traces before the project
 * itself goes. Every delete button uses this: the database mutation cannot reach Stripe or trace storage.
 * Throws with what went wrong when the project was not deleted.
 */
export async function deleteProjectCompletely(projectId: string, confirmationName: string, confirmationWord: string, request: typeof fetch = fetch): Promise<void> {
  const response = await request(`/api/projects/${encodeURIComponent(projectId)}/delete`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ confirmationName, confirmationWord }),
  });
  const body = (await response.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
  if (!response.ok || !body?.ok) throw new Error(body?.error ?? "The project could not be deleted.");
}
