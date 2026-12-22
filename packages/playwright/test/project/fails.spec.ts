import { expect, test } from "@playwright/test";

test("fails on purpose", () => {
  expect("cart").toBe("checkout");
});
