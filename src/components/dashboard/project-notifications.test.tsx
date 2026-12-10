// @vitest-environment node
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { NotificationsView, toggledPrefs } from "./project-notifications";

describe("ProjectNotifications", () => {
  it("flips one preference and leaves the other", () => {
    expect(toggledPrefs({ operational: true, product: false }, "product")).toEqual({ operational: true, product: true });
    expect(toggledPrefs({ operational: true, product: false }, "operational")).toEqual({ operational: false, product: false });
  });

  it("renders switches with their state and a green mark only for connected destinations", () => {
    const html = renderToStaticMarkup(
      createElement(NotificationsView, {
        projectId: "p1",
        destinations: [{ name: "Slack", connected: true }, { name: "Discord", connected: false }],
        prefs: { operational: true, product: false },
        onChange: () => {},
      }),
    );
    expect(html.match(/role="switch"/g)).toHaveLength(2);
    expect(html).toContain('aria-checked="true"');
    expect(html).toContain('aria-checked="false"');
    expect(html.match(/bg-\[#5BE3A0\]/g)).toHaveLength(1);
    expect(html).toContain("Not connected");
  });
});
