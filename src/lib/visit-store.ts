import { addDailyCount, readDailyCounts } from "./redis-cache.ts";
import { visitDay, type VisitDay, type VisitPage } from "./visits.ts";

/** Thirteen months, so a month can be compared with the same one a year earlier. */
const KEEP_SECONDS = 396 * 24 * 60 * 60;
/** Made-up site names can't fill the store: past this many different fields a day, new ones count as "other". */
const MAX_FIELDS = 500;

const key = (day: string) => `uncoil:visits:${day}`;
const utcDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export async function countVisit({ page, source }: { page: VisitPage; source: string }, now = Date.now()) {
  await addDailyCount(key(utcDay(now)), `${page}|${source}`, `${page}|other`, MAX_FIELDS, KEEP_SECONDS);
}

/** Oldest day first, days without visits included. */
export async function readVisits(days: number, now = Date.now()): Promise<VisitDay[]> {
  const list = Array.from({ length: days }, (_, i) => utcDay(now - (days - 1 - i) * 86_400_000));
  const stored = await readDailyCounts(list.map(key));
  return list.map((day, i) => visitDay(day, stored[i]));
}
