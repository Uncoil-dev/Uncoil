/** Whether a signal was aborted by someone leaving. A timeout, or an abort with the app's own error, is a failure. */
export function wasAborted(value: unknown) {
  return typeof AbortSignal === 'function' && value instanceof AbortSignal && value.aborted && /abort/i.test(String(value.reason?.name));
}
