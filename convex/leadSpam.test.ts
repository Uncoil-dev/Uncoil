import { expect, test } from "vitest";
import { looksLikeSpam } from "./leadSpam";

test("sales spam is flagged and real questions are not", () => {
  expect(looksLikeSpam({ email: "a@b.io", message: "We can get your site to the first page of Google with our SEO package" })).toBe(true);
  expect(looksLikeSpam({ email: "a@b.io", message: "Guest post offer for uncoil.dev, high domain authority" })).toBe(true);
  expect(looksLikeSpam({ email: "a@b.io", message: "see https://x.example and https://y.example for our rates" })).toBe(true);
  expect(looksLikeSpam({ email: "jane@acme.io", company: "Acme", message: "Our LangGraph agent loops on refunds, can Uncoil show where?" })).toBe(false);
  expect(looksLikeSpam({ email: "jane@acme.io", message: "Here is our repo https://github.com/acme/agent, traces stop after step 3" })).toBe(false);
  expect(looksLikeSpam({ email: "x@y.dev", message: "Is the SEOUL region supported?" })).toBe(false);
});
