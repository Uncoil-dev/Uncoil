/** Sends the browser to the Stripe billing portal of the signed-in person; false when no portal link came back. With a project, Stripe's back link returns to its Billing page. */
export async function openPortal(projectId?: string) {
  try {
    const response = await fetch("/api/stripe/portal", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ projectId }) });
    const data = await response.json() as { url?: string };
    if (data.url) window.location.assign(data.url);
    return Boolean(data.url);
  } catch {
    return false;
  }
}
