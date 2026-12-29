// @vitest-environment node
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { EmailRowsView, toggledPrefs } from "./project-notifications";

describe("email choices", () => {
  it("flips one preference and leaves the other", () => {
    expect(toggledPrefs({ operational: true, product: false }, "product")).toEqual({ operational: true, product: true });
    expect(toggledPrefs({ operational: true, product: false }, "operational")).toEqual({ operational: false, product: false });
  });

  it("renders one switch for each kind of email, with its state", () => {
    const html = renderToStaticMarkup(createElement(EmailRowsView, { prefs: { operational: true, product: false }, onChange: () => {} }));
    expect(html).toMatch(/aria-checked="true" aria-label="Setup help"/);
    expect(html).toMatch(/aria-checked="false" aria-label="Product updates"/);
  });
});
