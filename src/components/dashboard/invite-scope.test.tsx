import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { InviteScope } from "./invite-scope";

test("the invite screen says that an invited person sees every project, and how to keep a client apart", () => {
  const html = renderToStaticMarkup(createElement(InviteScope, { workspace: "Example Agency" }));
  expect(html).toContain("every project in Example Agency, whatever their role");
  expect(html).toContain("separate workspace");
});
