import { describe, expect, it } from "vitest";
import { clickOpensAnotherPage } from "./smooth-scroll";

const plain = { button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, defaultPrevented: false };
const link = (href: string, extra: Partial<{ target: string; download: boolean }> = {}) => ({ href, target: "", download: false, ...extra });
const here = "https://www.uncoil.dev/";

describe("clickOpensAnotherPage", () => {
  it("is true for a footer or menu link to another page", () => {
    expect(clickOpensAnotherPage(plain, link("/pricing"), here)).toBe(true);
    expect(clickOpensAnotherPage(plain, link("https://www.uncoil.dev/docs/quickstart"), here)).toBe(true);
  });

  it("is false for a hash link on the same page, so anchor glides still work", () => {
    expect(clickOpensAnotherPage(plain, link("/#faq"), here)).toBe(false);
  });

  it("is false when the click opens a new tab or a download", () => {
    expect(clickOpensAnotherPage({ ...plain, ctrlKey: true }, link("/pricing"), here)).toBe(false);
    expect(clickOpensAnotherPage({ ...plain, button: 1 }, link("/pricing"), here)).toBe(false);
    expect(clickOpensAnotherPage(plain, link("/pricing", { target: "_blank" }), here)).toBe(false);
    expect(clickOpensAnotherPage(plain, link("/report.pdf", { download: true }), here)).toBe(false);
  });
});
