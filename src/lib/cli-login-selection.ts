/** A terminal login must name its destination; replacing a key already in use needs a separate confirmation. */
export function canApproveTerminalLogin(choice: string | null, needsReplace: boolean, replaceOk: boolean) {
  return Boolean(choice) && (!needsReplace || replaceOk);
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
