import { expect, test } from "@playwright/test";

test.describe("account access contract", () => {
  // The managed Next server can take ~30s to compile the first public route
  // on a cold Windows run; keep assertions unchanged while allowing the
  // contract enough time to exercise the complete auth sequence.
  test.describe.configure({ mode: "serial", timeout: 120_000 });

  test("public entry points expose the complete unauthenticated path", async ({ page, request }) => {
    // One region is open, so the region address sends the visitor straight on.
    const region = await request.get("/cloud?next=%2Fsign-in", { maxRedirects: 0 });
    expect(region.status()).toBe(307);
    expect(region.headers().location).toMatch(/\/sign-in$/);

    await page.goto("/cloud/mode", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: "Choose your path." })).toBeVisible();
    await expect(page.getByText("Sandbox", { exact: true })).toBeVisible();
    await expect(page.getByText("Build", { exact: true })).toBeVisible();
    await page.getByRole("link", { name: /Open the demo/i }).click();
    await expect(page).toHaveURL(/\/demo\/project$/);
  });

  test("auth and recovery routes preserve usable forms", async ({ page }) => {
    for (const route of ["/sign-in", "/sign-up", "/forgot-password", "/reset-password"]) {
      await page.goto(route, { waitUntil: "domcontentloaded" });
      await expect(page.locator("main")).toBeVisible();
    }
    await page.goto("/sign-in?redirect_url=%2Fpricing%2Fcheckout%3Fplan%3Dpro&intent=build", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Create one" })).toHaveAttribute("href", /redirect_url=/);
    await page.goto("/sign-in?redirect=%2Flegacy&redirect_url=%2Fcanonical%3Ftab%3Dmembers", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("link", { name: "Create one" })).toHaveAttribute("href", /redirect_url=%2Fcanonical%3Ftab%3Dmembers/);
  });

  test("missing invitations explain the recoverable state", async ({ page }) => {
    await page.goto("/accept-invitation", { waitUntil: "domcontentloaded" });
    await expect(page.getByText("This invitation link is incomplete.")).toBeVisible();
  });

  test("the check-email page says when it can't reach us, and goes on by itself once the email is confirmed", async ({ page }) => {
    let answer: "waiting" | "offline" | "confirmed" = "waiting";
    await page.route("**/api/auth/get-session*", (route) => answer === "offline"
      ? route.abort("internetdisconnected")
      : route.fulfill({ json: { session: { id: "s1", userId: "u1" }, user: { id: "u1", email: "new@example.com", emailVerified: answer === "confirmed" } } }));
    await page.goto("/sign-up/check-email", { waitUntil: "domcontentloaded" });
    await expect(page.getByText("new@example.com")).toBeVisible({ timeout: 30_000 });
    const confirmed = page.getByRole("button", { name: "I have confirmed it" });
    await confirmed.click();
    await expect(page.getByText(/^Not confirmed yet/)).toBeVisible();

    answer = "offline";
    await confirmed.click();
    await expect(page.getByText(/^We could not reach Uncoil/)).toBeVisible();
    await expect(page.getByText(/^Not confirmed yet/)).toHaveCount(0);

    // Confirmed on a phone: nobody touches this page again.
    answer = "confirmed";
    await page.waitForURL(/\/auth\/callback\?redirect_url=%2Fonboarding$/, { timeout: 15_000, waitUntil: "commit" });
  });

  test("project routes do not render invalid Convex IDs before authentication", async ({ page }) => {
    const pageErrors: Error[] = [];
    page.on("pageerror", (error) => pageErrors.push(error));
    await page.goto("/dashboard/demo-project/settings", { waitUntil: "domcontentloaded" });
    await expect(page).toHaveURL(/\/sign-in\?redirect_url=%2Fdashboard%2Fdemo-project%2Fsettings$/, { timeout: 30_000 });
    expect(pageErrors, "an unauthenticated project route must not surface a Convex ID error").toEqual([]);
  });

  test("a typed email and password follow the visitor between sign-in and sign-up, and are kept nowhere else", async ({ page }) => {
    const email = page.getByLabel("Email address");
    const password = page.locator("#auth-password");
    await page.goto("/sign-in?redirect_url=%2Fdashboard%2Fp1%2Fruns", { waitUntil: "networkidle" });
    await email.fill("new.person@example.com");
    await password.fill("made-up-Pass-4821");

    await page.getByRole("link", { name: "Create one" }).click();
    await expect(page).toHaveURL(/\/sign-up\?redirect_url=%2Fdashboard%2Fp1%2Fruns$/, { timeout: 30_000 });
    await expect(email).toHaveValue("new.person@example.com");
    await expect(password).toHaveValue("made-up-Pass-4821");
    await expect(password).toHaveAttribute("type", "password");

    await password.fill("made-up-Pass-9999");
    await page.getByRole("link", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(/\/sign-in\?redirect_url=%2Fdashboard%2Fp1%2Fruns$/, { timeout: 30_000 });
    await expect(email).toHaveValue("new.person@example.com");
    await expect(password).toHaveValue("made-up-Pass-9999");

    const kept = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie, history.state, location.href]));
    expect(kept).not.toContain("made-up-Pass");
    await page.reload({ waitUntil: "networkidle" });
    await expect(password).toHaveValue("");
  });

  test("sign-up and sign-in fit a small laptop window without scrolling", async ({ page }) => {
    // What a 14 inch laptop leaves for the page once the browser and taskbar take their share.
    await page.setViewportSize({ width: 1280, height: 631 });
    for (const route of ["/sign-up", "/sign-in"]) {
      await page.goto(route, { waitUntil: "domcontentloaded" });
      await expect(page.getByRole("complementary").getByRole("heading", { level: 2 }).first()).toBeInViewport({ ratio: 1 });
      expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(631);
    }
  });

  test("cloud entry remains usable on mobile and by keyboard", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/cloud/mode", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: "Choose your path." })).toBeVisible();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await expect(page.locator(":focus")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
});
