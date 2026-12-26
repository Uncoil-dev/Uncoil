import { ConvexError } from "convex/values";

/** A terminal login must name its destination; replacing a key already in use needs a separate confirmation. */
export function canApproveTerminalLogin(choice: string | null, needsReplace: boolean, replaceOk: boolean) {
  return Boolean(choice) && (!needsReplace || replaceOk);
}

/**
 * The destination to start from: a new project when the terminal asked for one by name (`login --new <name>`),
 * otherwise the project a setup page is waiting for. The person still has to press connect.
 */
export function startingTerminalChoice(choice: string | null, requestedNewProjectName: string | null | undefined, newProject: string, waitingProjectId: string | null = null) {
  if (choice !== null) return choice;
  return requestedNewProjectName?.trim() ? newProject : waitingProjectId;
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

export type TerminalChoice = { kind: "none" } | { kind: "new"; name: string } | { kind: "existing"; name: string; replacesKey: boolean };

/** What the connect button says and what connecting will do, spelled out for the chosen destination. */
export function terminalLoginSummary(choice: TerminalChoice): { button: string; steps: string[] } {
  const toTerminal = "The key is sent only to your terminal.";
  if (choice.kind === "none") return { button: "Choose a project first", steps: [] };
  if (choice.kind === "new") {
    return {
      button: `Create ${choice.name} and connect`,
      steps: [`A new project, ${choice.name}, is created.`, "It gets its own API key.", toTerminal],
    };
  }
  return {
    button: `Connect to ${choice.name}`,
    steps: [`A new API key is made for ${choice.name}.`, ...(choice.replacesKey ? ["The old key stops working."] : []), toTerminal],
  };
}
