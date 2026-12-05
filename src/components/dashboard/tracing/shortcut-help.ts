export type ShortcutPage = "tracing" | "steps";

export type ShortcutHelpEntry = { keys: string[]; label: string; pages: ShortcutPage[] };

/**
 * Every keyboard shortcut the Tracing and Steps pages respond to, shown in the "?" overlay.
 * A new shortcut adds one entry here and the overlay lists it.
 */
export const SHORTCUT_HELP: ShortcutHelpEntry[] = [
  { keys: ["/"], label: "Focus the search box", pages: ["tracing", "steps"] },
  { keys: ["j", "Down"], label: "Select the next trace", pages: ["tracing"] },
  { keys: ["k", "Up"], label: "Select the previous trace", pages: ["tracing"] },
  { keys: ["j"], label: "Select the next step", pages: ["steps"] },
  { keys: ["k"], label: "Select the previous step", pages: ["steps"] },
  { keys: ["Esc"], label: "Close the open trace", pages: ["tracing", "steps"] },
  { keys: ["?"], label: "Show this list", pages: ["tracing", "steps"] },
];

export function shortcutsForPage(page: ShortcutPage): ShortcutHelpEntry[] {
  return SHORTCUT_HELP.filter((entry) => entry.pages.includes(page));
}
