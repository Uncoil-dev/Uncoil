/** Whether a write to stderr failed before. Node.js swallows the first such error of a console and lets the next one end the process. */
function stderrIsBroken() {
  const stderr = typeof process === "undefined" ? undefined : process.stderr as typeof process.stderr & { _writableState?: { errorEmitted?: boolean } } | undefined;
  return Boolean(stderr && (stderr.destroyed || stderr.errored || stderr._writableState?.errorEmitted));
}

/** Prints a message of the SDK to stderr. It never throws and never ends the app: the reader of stderr can be gone, the disk full or the console replaced. */
export function warn(message: string) {
  try {
    if (!stderrIsBroken()) console.warn(message);
  } catch { /* A message that cannot be printed is not worth an error in the app. */ }
}
