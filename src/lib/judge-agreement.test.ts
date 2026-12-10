import { describe, expect, it } from "vitest";
import { agreementSentence, labelVerdict, summariseAgreement } from "./judge-agreement";

const pair = (human: boolean, judge: boolean, traceId = `${human}-${judge}-${Math.random()}`) => ({ traceId, human, judge });

describe("judge agreement", () => {
  it("only treats Good and Bad as verdicts", () => {
    expect(labelVerdict("Good")).toBe(true);
    expect(labelVerdict(" bad ")).toBe(false);
    expect(labelVerdict("needs work")).toBeNull();
    expect(labelVerdict("unsure")).toBeNull();
    expect(labelVerdict(undefined)).toBeNull();
  });

  it("counts which way the check was wrong", () => {
    const result = summariseAgreement([pair(true, true), pair(false, false), pair(false, true), pair(true, false), pair(true, true)]);
    expect(result).toMatchObject({ compared: 5, agreed: 3, rate: 0.6, missedBad: 1, flaggedGood: 1, enough: true });
    expect(result.disagreements).toHaveLength(2);
  });

  it("says when there is too little to trust", () => {
    expect(agreementSentence(summariseAgreement([pair(true, true), pair(false, false)]))).toContain("too few to trust");
    expect(agreementSentence(summariseAgreement([]))).toBe("No labelled runs could be compared.");
    expect(agreementSentence(summariseAgreement([pair(true, true), pair(false, false), pair(true, true)]))).toBe("Agrees with you on 3 of 3 runs (100%).");
  });
});
