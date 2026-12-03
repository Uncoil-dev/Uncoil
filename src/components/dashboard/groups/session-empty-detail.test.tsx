import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SessionEmptyDetail } from "./session-empty-detail";

describe("SessionEmptyDetail", () => {
  it("uses the dark dashboard background and tells the visitor to pick a session", () => {
    const html = renderToStaticMarkup(<SessionEmptyDetail />);
    expect(html).toContain("bg-[#090909]");
    expect(html).not.toMatch(/bg-\[#ECEAE3\]/i);
    expect(html).toContain("Pick a session to see its runs");
  });
});
