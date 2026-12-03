/** A terminal login must name its destination; replacing a key already in use needs a separate confirmation. */
export function canApproveTerminalLogin(choice: string | null, needsReplace: boolean, replaceOk: boolean) {
  return Boolean(choice) && (!needsReplace || replaceOk);
}

/**
 * What the terminal sign-in page says when connecting fails. The backend sends a code and a plain message with
 * every expected failure (including the Free project limit and unverified email); anything else, such as a
 * dropped connection, gets a message that still says what to try.
 */
export function terminalLoginErrorMessage(error: unknown) {
  const data = error && typeof error === "object" && "data" in error ? (error as { data: unknown }).data : undefined;
  if (data && typeof data === "object" && typeof (data as { message?: unknown }).message === "string") {
    return (data as { message: string }).message;
  }
  if (typeof data === "string" && data) return data;
  const text = error instanceof Error ? error.message : "";
  if (/failed to fetch|network|connection lost|websocket/i.test(text)) {
    return "We lost the connection to Uncoil before the terminal was connected. Check your internet, then press Connect again. Your code still works for a few minutes.";
  }
  return "We could not connect this terminal, and the server did not say why. Press Connect again; if it keeps failing, run the login command again for a fresh code.";
}
