/** Shared secret held only by the web server and Convex, for functions that the server calls without a signed-in user. */
export function isServerAuthorized(serverSecret: string | undefined) {
  const expected = process.env.EVALUATION_INTERNAL_SECRET;
  if (!expected || !serverSecret || serverSecret.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ serverSecret.charCodeAt(i);
  return diff === 0;
}

export function requireServer(serverSecret: string | undefined) {
  if (!isServerAuthorized(serverSecret)) throw new Error("Unauthorized");
}
