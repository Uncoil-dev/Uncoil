// @vitest-environment node
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DEVICE_LOGIN_TTL_MS } from "../../../convex/deviceLogins";
import AuthErrorPage from "@/app/(frontend)/auth/error/page";
import { TERMINAL_SAFETY } from "./cli-login-confirm";

describe("small auth pages in the shared frame", () => {
  it("gives the sign-in error page one heading above a single way back to sign in", () => {
    const html = renderToStaticMarkup(<AuthErrorPage />);
    expect(html.match(/<h1[\s>]/g)).toHaveLength(1);
    expect(html.match(/href="\/sign-in"/g)).toHaveLength(1);
    expect(html.indexOf("<h1")).toBeLessThan(html.indexOf('href="/sign-in"'));
    expect(html).toContain("No account changes were made");
  });

  it("states the same code lifetime on the terminal page as the device login uses", () => {
    const minutes = DEVICE_LOGIN_TTL_MS / 60_000;
    expect(TERMINAL_SAFETY.map((row) => row.text).join(" ")).toContain(`after ${minutes} minutes`);
  });
});
