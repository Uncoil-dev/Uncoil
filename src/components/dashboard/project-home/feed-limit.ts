/** The most feed items drawn at once; the feed is sorted problems first, so the cut drops the least urgent. */
export const FEED_LIMIT = 100;

export function limitFeed<T>(items: T[], limit = FEED_LIMIT): { shown: T[]; hidden: number } {
  return items.length > limit ? { shown: items.slice(0, limit), hidden: items.length - limit } : { shown: items, hidden: 0 };
}
