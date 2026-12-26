import {
  getOnboardingStepIndex,
  onboardingSteps,
  type OnboardingStepId,
} from "@/components/onboarding/onboarding-progress";
import { ArrivedText } from "@/components/onboarding/arrived-text";
import { OnboardingEscapeLink } from "@/components/onboarding/onboarding-escape-link";
import { OnboardingBackButton } from "@/components/onboarding/onboarding-back-button";
import { OnboardingStepViewed } from "@/components/onboarding/onboarding-step-viewed";
import { Suspense } from "react";
import { OnboardingFrame } from "@/components/onboarding/onboarding-frame";
import { PixelStepper } from "@/components/onboarding/onboarding-stepper";
import { SetupPage } from "@/components/onboarding/setup-page";
import { SetupScene, type SetupSceneKind } from "@/components/onboarding/setup-scene";
import { SetupRunsPanel } from "@/components/onboarding/setup-runs-panel";

const stepPresentation = {
  project: { label: "Name your project", note: "One project per agent or product. Every run, tool call and cost lands in it." },
  "api-key": { label: "Grab your key", note: "Your agent uses this key to talk to Uncoil. The next step has it ready to copy." },
  install: { label: "Send your first run", note: "Follow the steps, then run your agent once. This page lights up the moment Uncoil hears it." },
  waiting: { label: "Send your first run", note: "Run your agent once. This page lights up the moment Uncoil hears it." },
  success: { label: "You're live", note: "Your first run arrived. Open it and see every step as a map." },
} satisfies Record<OnboardingStepId, { label: string; note: string }>;

const sceneFor: Record<OnboardingStepId, SetupSceneKind> = { project: "project", "api-key": "key", install: "run", waiting: "run", success: "run" };

export function OnboardingShell({
  currentStep,
  children,
}: {
  currentStep: OnboardingStepId;
  children: React.ReactNode;
}) {
  const presentation = stepPresentation[currentStep];
  const activeIndex = getOnboardingStepIndex(currentStep);
  // The first two steps are short, so the project's live Runs list sits beside them. Step 3 has its own wide guide.
  const sideBySide = currentStep === "project" || currentStep === "api-key";
  return (
    <OnboardingFrame>
      <OnboardingStepViewed step={currentStep} />
      <SetupPage
        eyebrow={activeIndex >= onboardingSteps.length ? "All steps done" : `Step ${activeIndex + 1} of ${onboardingSteps.length}`}
        title={currentStep === "install" ? <ArrivedText waiting={presentation.label} arrived="Your first run is in" /> : presentation.label}
        purpose={currentStep === "install" ? <ArrivedText waiting={presentation.note} arrived="Uncoil recorded every step it sent. Open it to see what your agent did." /> : presentation.note}
        scene={sideBySide ? undefined : <SetupScene kind={sceneFor[currentStep]} arrived={currentStep === "success"} />}
        aside={sideBySide ? <SetupRunsPanel hasProject={currentStep !== "project"} /> : undefined}
        progress={<PixelStepper activeIndex={activeIndex} />}
        actions={<Suspense fallback={null}><OnboardingEscapeLink currentStep={currentStep} /></Suspense>}
      >
        <OnboardingBackButton currentStep={currentStep} />
        {children}
      </SetupPage>
    </OnboardingFrame>
  );
}
