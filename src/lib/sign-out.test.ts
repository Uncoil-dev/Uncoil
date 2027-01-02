import { expect, test } from "vitest";
import { signOutFromMenu } from "./sign-out";

test.each([
  ["a sign-out that worked", async (on: { onSuccess: () => void }) => on.onSuccess(), "/"],
  ["a sign-out the server refused", async (on: { onError: () => void }) => on.onError(), "/sign-out"],
  ["a sign-out that never left the browser", async () => { throw new TypeError("Failed to fetch"); }, "/sign-out"],
])("%s ends on the right page", async (_name, answer, page) => {
  const opened: string[] = [];
  await signOutFromMenu({ signOut: async ({ fetchOptions }) => answer(fetchOptions) }, (path) => opened.push(path));
  expect(opened).toEqual([page]);
});
