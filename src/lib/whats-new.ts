import { shipped, type Chapter } from "@/components/marketing/changelog/changelog-data";

export type WhatsNewItem = { lead: string; kind: string; area: string };

/** The newest user-facing changes (features, fixes, SDK) in plain text, newest first. */
export function whatsNewItems(chapters: readonly Chapter[], limit = 6): WhatsNewItem[] {
  return shipped(chapters)
    .slice(0, limit)
    .map((e) => ({ lead: e.lead.replace(/`/g, ""), kind: e.kind, area: e.area }));
}

/**
 * How many items are newer than the last one the person has seen. Nothing seen yet counts every
 * item; a seen item that has scrolled out of the list counts the whole list.
 */
export function unreadCount(items: readonly WhatsNewItem[], seenLead: string | null): number {
  if (!seenLead) return items.length;
  const at = items.findIndex((i) => i.lead === seenLead);
  return at === -1 ? items.length : at;
}
