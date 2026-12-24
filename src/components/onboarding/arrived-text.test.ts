import { afterEach, expect, it, vi } from "vitest";
import { watchArrived } from "./arrived-text";
import { publishOnboardingDraft } from "./onboarding-draft";

afterEach(() => vi.unstubAllGlobals());

it("reports the arrival once, and lets the next project's setup start as not arrived", () => {
  vi.stubGlobal("window", new EventTarget());
  const seen: boolean[] = [];
  const stop = watchArrived((arrived) => seen.push(arrived));
  publishOnboardingDraft({ arrived: true });
  publishOnboardingDraft({ name: "other" });
  publishOnboardingDraft({ arrived: false });
  expect(seen).toEqual([true, false]);
  stop();

  const late: boolean[] = [];
  watchArrived((arrived) => late.push(arrived))();
  expect(late).toEqual([false]);
});
