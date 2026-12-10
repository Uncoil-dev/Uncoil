import { describe, expect, it } from "vitest";
import { parseReleaseLog } from "@/lib/changelog-feed";
import { buildChapters } from "@/components/marketing/changelog/changelog-data";
import { unreadCount, whatsNewItems } from "./whats-new";

const LOG = `## [Unreleased]

### Features
- Alerts reach Discord. A failed run posts once.
- Both clients read \`UNCOIL_API_KEY\` from env files. Real values win.

### Fixes
- Slack alerts arrive again.

### Plans
- Release keeping note. Not a change.

## [0.2.0] — 2026-09-03

### Features
- Older thing. Details.
`;

describe("whatsNewItems", () => {
  const items = whatsNewItems(buildChapters(parseReleaseLog(LOG)), 3);

  it("lists newest user-facing changes first, without release-keeping notes or code ticks", () => {
    expect(items.map((i) => i.lead)).toEqual([
      "Alerts reach Discord.",
      "Both clients read UNCOIL_API_KEY from env files.",
      "Slack alerts arrive again.",
    ]);
  });

  it("counts items newer than the last one seen", () => {
    expect(unreadCount(items, null)).toBe(3);
    expect(unreadCount(items, items[0].lead)).toBe(0);
    expect(unreadCount(items, items[2].lead)).toBe(2);
    expect(unreadCount(items, "gone from the list")).toBe(3);
  });
});
