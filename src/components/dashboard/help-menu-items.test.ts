import { describe, expect, it } from "vitest";
import { helpItems } from "./help-menu-items";

describe("helpItems", () => {
  it("offers email, a call, docs and the ideas board, with the project named in the email subject", () => {
    const items = helpItems("https://www.uncoil.dev", "p1");
    expect(items.map((item) => item.id)).toEqual(["email", "call", "docs", "ideas"]);
    expect(items[0].href).toBe("mailto:admin@uncoil.dev?subject=Help%20with%20project%20p1");
    expect(items[1].href).toMatch(/^mailto:hello@uncoil\.dev\?subject=Agent%20Failure%20Fit%20Call/);
    expect(items[2].href).toBe("https://www.uncoil.dev/docs");
  });

  it("uses a generic subject when there is no project yet", () => {
    expect(helpItems("https://www.uncoil.dev")[0].href).toContain("subject=Help%20with%20Uncoil");
  });
});
