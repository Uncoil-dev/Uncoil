/** A terminal login must name its destination; replacing a key already in use needs a separate confirmation. */
export function canApproveTerminalLogin(choice: string | null, needsReplace: boolean, replaceOk: boolean) {
  return Boolean(choice) && (!needsReplace || replaceOk);
}
