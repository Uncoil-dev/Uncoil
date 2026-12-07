import { expect, test } from "vitest";
import { orgClaims } from "./orgClaims";

test("a removed member's session no longer carries the organization id", () => {
  expect(orgClaims("org_1", null)).toEqual({});
});

test("a current member carries the organization id and role", () => {
  expect(orgClaims("org_1", { role: "viewer" })).toEqual({ org_id: "org_1", org_role: "viewer" });
});

test("no active organization yields no claims", () => {
  expect(orgClaims(undefined, null)).toEqual({});
});
