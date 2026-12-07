export const DAYS = 30;

/** Hours that cross a rule of the form "more than N failed runs in an hour". */
export function firedHours(hours: readonly number[], threshold: number) {
  return hours.filter((h) => h > threshold).length;
}

/** Spans a month for a given number of runs a day and steps per run. A span is one recorded step. */
export function monthlySpans(runsPerDay: number, stepsPerRun: number) {
  return runsPerDay * stepsPerRun * DAYS;
}
