export type RunThumbs = { runId: string; up: number; down: number };

export type SessionFeedback = {
  up: number;
  down: number;
  /** Thumbs up minus thumbs down across every run in the session. */
  net: number;
  /** Run id of the earliest run that received a thumbs down, if any. */
  firstNegativeRunId: string | null;
  /** 1-based position of that run in the session, if any. */
  firstNegativeTurn: number | null;
};

/** Rolls per-run thumbs up into one session summary. `runs` must be ordered oldest first. */
export function rollUpSessionFeedback(runs: RunThumbs[]): SessionFeedback {
  let up = 0;
  let down = 0;
  let firstNegative = -1;
  runs.forEach((run, index) => {
    up += run.up;
    down += run.down;
    if (firstNegative < 0 && run.down > 0) firstNegative = index;
  });
  return {
    up,
    down,
    net: up - down,
    firstNegativeRunId: firstNegative < 0 ? null : runs[firstNegative].runId,
    firstNegativeTurn: firstNegative < 0 ? null : firstNegative + 1,
  };
}
