/** JSON response for tenant data: shared caches and CDNs must never store it. */
export const PRIVATE_CACHE_CONTROL = "private, no-store";

export function privateJson(body: unknown, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers);
  headers.set("Cache-Control", PRIVATE_CACHE_CONTROL);
  return Response.json(body, { ...init, headers });
}
