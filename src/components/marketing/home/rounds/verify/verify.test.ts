import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { DAILY, DAYS, SHOTS, WEEK } from "./data.ts";

test("the daily failures add up to the week totals the sections quote", () => {
  assert.equal(DAILY.length, DAYS.length);
  const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);
  assert.equal(sum(DAILY.slice(0, 7)), 83);
  assert.equal(sum(DAILY.slice(7)), 9);
  assert.match(WEEK[0].note, /^83 of .* then 9 of /);
});

test("every screen the takes show is a file in public/images", () => {
  for (const s of Object.values(SHOTS)) assert.ok(existsSync(new URL(`../../../../../../public${s.src}`, import.meta.url)), `${s.src} is missing`);
});
