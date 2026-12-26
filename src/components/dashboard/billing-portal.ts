/** Opens the signed-in person's own Stripe billing portal. `projectId` only decides the page to come back to. False when it did not open. */
export async function openBillingPortal(projectId?: string) {
  try {
    const response = await fetch("/api/stripe/portal", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ projectId }) });
    const { url } = await response.json() as { url?: string };
    if (url) window.location.assign(url);
    return Boolean(url);
  } catch {
    return false;
  }
}
