/** How closely an AI check agrees with the verdicts a person already gave on real runs. Pure, so it is easy to test. */

export const MAX_AGREEMENT_RUNS = 10;
export const MIN_AGREEMENT_RUNS = 3;

/** One run the person judged themselves, and what the AI check said about it. */
export type AgreementPair = { traceId: string; human: boolean; judge: boolean };

/** Reviewer labels that clearly mean pass or fail. "Needs work" and "unsure" are left out: they say nothing about a yes/no check. */
export function labelVerdict(label: string | undefined): boolean | null {
  const text = label?.trim().toLowerCase();
  if (text === "good") return true;
  if (text === "bad") return false;
  return null;
}

export type Agreement = {
  compared: number;
  agreed: number;
  /** Share of compared runs where both said the same thing, 0 to 1; null when nothing was compared. */
  rate: number | null;
  /** The check passed a run the person marked bad. */
  missedBad: number;
  /** The check failed a run the person marked good. */
  flaggedGood: number;
  enough: boolean;
  disagreements: AgreementPair[];
};

export function summariseAgreement(pairs: AgreementPair[]): Agreement {
  const disagreements = pairs.filter((pair) => pair.human !== pair.judge);
  return {
    compared: pairs.length,
    agreed: pairs.length - disagreements.length,
    rate: pairs.length ? (pairs.length - disagreements.length) / pairs.length : null,
    missedBad: disagreements.filter((pair) => !pair.human && pair.judge).length,
    flaggedGood: disagreements.filter((pair) => pair.human && !pair.judge).length,
    enough: pairs.length >= MIN_AGREEMENT_RUNS,
    disagreements,
  };
}

/** Plain sentence for the result, honest about small samples. */
export function agreementSentence(result: Agreement): string {
  if (result.rate === null) return "No labelled runs could be compared.";
  const base = `Agrees with you on ${result.agreed} of ${result.compared} runs (${Math.round(result.rate * 100)}%).`;
  return result.enough ? base : `${base} That is too few to trust: label at least ${MIN_AGREEMENT_RUNS} runs.`;
}
