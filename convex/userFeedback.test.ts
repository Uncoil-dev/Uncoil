import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { shouldAskSurvey } from "../src/lib/signup-survey";

const modules = import.meta.glob("./**/*.ts");
const good = { heardFrom: "Reddit", building: "Support bot", teamSize: "Just me" };

function setup() {
  const t = convexTest(schema, modules);
  const user = t.withIdentity({ subject: "user-" + Math.random().toString(36).slice(2), email: "Person@Example.com", name: "Person" });
  return { t, user };
}

test("signed-out callers are rejected", async () => {
  const { t } = setup();
  await expect(t.mutation(api.userFeedback.answerSurvey, good)).rejects.toThrow("Sign in first");
  expect(await t.query(api.userFeedback.mine, {})).toBeNull();
});

test("only offered answers are stored, and the first answer stays", async () => {
  const { t, user } = setup();
  await expect(user.mutation(api.userFeedback.answerSurvey, { ...good, teamSize: "<script>" })).rejects.toThrow("Pick one answer");
  await user.mutation(api.userFeedback.answerSurvey, good);
  await user.mutation(api.userFeedback.answerSurvey, { ...good, heardFrom: "Google" });
  const rows = await t.run((ctx) => ctx.db.query("userFeedback").collect());
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ ...good, email: "person@example.com", surveyStatus: "answered" });
  expect(shouldAskSurvey(await user.query(api.userFeedback.mine, {}), true)).toBe(false);
});

test("a skipped card comes back once, only after the first fix", async () => {
  const { user } = setup();
  expect(shouldAskSurvey(await user.query(api.userFeedback.mine, {}), false)).toBe(false);
  expect(shouldAskSurvey(await user.query(api.userFeedback.mine, {}), true)).toBe(true);
  await user.mutation(api.userFeedback.skipSurvey, {});
  expect(shouldAskSurvey(await user.query(api.userFeedback.mine, {}), true)).toBe(false);
  await user.mutation(api.userFeedback.markFirstFix, {});
  expect(shouldAskSurvey(await user.query(api.userFeedback.mine, {}), true)).toBe(true);
  await user.mutation(api.userFeedback.skipSurvey, {});
  expect(shouldAskSurvey(await user.query(api.userFeedback.mine, {}), true)).toBe(false);
});

test("the first fix rating stays and takes one later comment", async () => {
  const { t, user } = setup();
  await user.mutation(api.userFeedback.rateFix, { helped: true });
  await user.mutation(api.userFeedback.rateFix, { helped: false, comment: "  Prompt was too long  " });
  await user.mutation(api.userFeedback.rateFix, { helped: false, comment: "second" });
  const [row] = await t.run((ctx) => ctx.db.query("userFeedback").collect());
  expect(row).toMatchObject({ fixHelped: true, fixComment: "Prompt was too long" });
  expect(row.firstFixAt).toBeTypeOf("number");
});
