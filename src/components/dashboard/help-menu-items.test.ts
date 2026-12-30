import { describe, expect, it } from "vitest";
import { helpItems } from "./help-menu-items";

describe("helpItems", () => {
  it("offers email, docs and the ideas board, with the project named in the email subject", () => {
    const items = helpItems("https://www.uncoil.dev", "p1");
    expect(items.map((item) => item.id)).toEqual(["email", "docs", "ideas"]);
    expect(items[0].href).toBe("mailto:admin@uncoil.dev?subject=Help%20with%20project%20p1");
    expect(items[1].href).toBe("https://www.uncoil.dev/docs");
  });

  it("uses a generic subject when there is no project yet", () => {
    expect(helpItems("https://www.uncoil.dev")[0].href).toContain("subject=Help%20with%20Uncoil");
  });
});
