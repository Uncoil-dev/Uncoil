/**
 * For what a callback of the app returned, when its result is not waited for. An async callback that fails would otherwise end the
 * process as an unhandled rejection. Returns the value as it came.
 */
export function ignoreRejection<T>(returned: T): T {
  try {
    if (returned instanceof Promise) returned.catch(() => {});
  } catch { /* a value that cannot be looked at */ }
  return returned;
}
