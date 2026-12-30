import { expect, test } from "vitest";
import { mailboxOf, sameMailbox } from "./mailbox";

test("only spellings that reach the same inbox count as one", () => {
  for (const same of ["ada.love@gmail.com", " Ada.Love+x@GMAIL.com ", "adalove@googlemail.com"]) expect(mailboxOf(same), same).toBe("adalove@gmail.com");
  expect(sameMailbox("ada+x@outlook.com", "ada@outlook.com")).toBe(true);
  for (const [a, b] of [["ada.love@outlook.com", "adalove@outlook.com"], ["ada+x@acme.com", "ada@acme.com"], ["a.da@acme.com", "ada@acme.com"], ["ada@gmail.com", "ada@gmail.com.evil.com"]]) expect(sameMailbox(a, b), `${a} ${b}`).toBe(false);
});
