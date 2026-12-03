import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { DemoUpgradeLinks } from "./demo-upgrade-links";

test("the sample project's upgrade links avoid classes the dark shell repaints", () => {
  const html = renderToStaticMarkup(<DemoUpgradeLinks />);
  expect(html).not.toContain("bg-white");
  expect(html).toContain("Start Pro");
  expect(html).toContain("bg-[#f4d44d]");
});
