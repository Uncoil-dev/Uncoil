/** The setup pages in order, for the step numbers in analytics. */
export const onboardingSteps = [
  { id: "project" },
  { id: "install" },
] as const;

/** "waiting" and "success" are legacy routes that now fold into the last step. */
export type OnboardingStepId = (typeof onboardingSteps)[number]["id"] | "waiting" | "success";

export function getOnboardingStepIndex(step: OnboardingStepId) {
  if (step === "waiting") return onboardingSteps.length - 1;
  if (step === "success") return onboardingSteps.length;
  return onboardingSteps.findIndex((candidate) => candidate.id === step);
}
