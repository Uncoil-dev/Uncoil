/** The closing scene's beats: 0 waiting, 1 to 6 steps recorded, 7 failed, 8 tracing back, 9 cause found. */
export const FOUND = 9;

/** How long each beat lasts, in ms: recording is quick, the failure and the trace back get a pause. */
export function beatMs(phase: number) {
  if (phase === 0) return 200;
  return phase < 6 ? 340 : phase === 6 ? 520 : phase === 7 ? 650 : 700;
}

export const two = (n: number) => String(n).padStart(2, "0");

/** The run's clock: it ticks while the run records and stops at 2:01 once the cause is found. */
export function clockAt(phase: number) {
  return phase >= FOUND ? "02:01:00" : `02:00:${two(Math.min(58, phase * 8))}`;
}
