const START = Date.now() - performance.now();

/** The time like Date.now(), but a clock of the machine that is set back or forward does not move it. For waits and durations, not for dates that are sent. */
export const clock = () => START + performance.now();

/** Whole milliseconds since a time of `clock()`. */
export const msSince = (start: number) => Math.max(0, Math.floor(clock() - start));
