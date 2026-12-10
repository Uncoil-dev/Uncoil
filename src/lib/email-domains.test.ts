import { expect, test } from "vitest";
import { emailDomain, isPublicEmailDomain } from "./email-domains";

test("emailDomain lower-cases the domain and rejects addresses without one", () => {
  expect(emailDomain("Dev@Acme.COM")).toBe("acme.com");
  expect(emailDomain("a@b@team.acme.io")).toBe("team.acme.io");
  for (const bad of ["", null, "no-at-sign", "@acme.com", "dev@localhost", "dev@acme..com", "dev@ac me.com"]) {
    expect(emailDomain(bad)).toBeNull();
  }
});

test("isPublicEmailDomain catches free providers and their subdomains but not company domains", () => {
  expect(isPublicEmailDomain("gmail.com")).toBe(true);
  expect(isPublicEmailDomain("GMAIL.com")).toBe(true);
  expect(isPublicEmailDomain("eu.proton.me")).toBe(true);
  for (const regional of ["hotmail.fr", "outlook.de", "yahoo.co.jp", "live.co.uk", "gmx.at", "protonmail.ch"]) expect(isPublicEmailDomain(regional)).toBe(true);
  expect(isPublicEmailDomain("mailinator.com")).toBe(true);
  expect(isPublicEmailDomain("acme.com")).toBe(false);
  expect(isPublicEmailDomain("live.acme.com")).toBe(false);
  expect(isPublicEmailDomain("gmail.com.acme.io")).toBe(false);
});
