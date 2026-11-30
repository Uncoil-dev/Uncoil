import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { getDocs } from "@/lib/markdoc-docs";
import { MarkdocDoc } from "./markdoc-doc";

describe("MarkdocDoc", () => {
  it("gives every h2/h3 the id that the table of contents links to", () => {
    for (const doc of getDocs()) {
      const html = renderToStaticMarkup(createElement(MarkdocDoc, { content: doc.content }));
      const ids = [...html.matchAll(/<h[23][^>]*\sid="([^"]+)"/g)].map((m) => m[1]);
      expect(ids, doc.slug).toEqual(doc.headings.map((h) => h.id));
    }
  });
});
