import { ConvexError } from "convex/values";

/** A terminal login must name its destination; replacing a key already in use needs a separate confirmation. */
export function canApproveTerminalLogin(choice: string | null, needsReplace: boolean, replaceOk: boolean) {
  return Boolean(choice) && (!needsReplace || replaceOk);
}

/** Turns a failed approval into a message that says what failed and what to do, with a code to quote to support. */
export function approvalErrorMessage(error: unknown) {
  const data = error instanceof ConvexError ? (error.data as { code?: unknown; message?: unknown }) : null;
  if (data && typeof data.message === "string") {
    return typeof data.code === "string" ? `${data.message} (code: ${data.code})` : data.message;
  }
  const text = error instanceof Error ? error.message.toLowerCase() : "";
  if (text.includes("failed to fetch") || text.includes("network") || text.includes("connection")) {
    return "We lost the connection to Uncoil before the key was made. Check your internet, then click Connect again. (code: network)";
  }
  return "Something went wrong on our side and no key was made. Run the login command again; if it keeps failing, contact support. (code: unknown)";
}
