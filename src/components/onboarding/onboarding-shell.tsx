import {
  getOnboardingStepIndex,
  onboardingSteps,
  type OnboardingStepId,
} from "@/components/onboarding/onboarding-progress";
import { OnboardingEscapeLink } from "@/components/onboarding/onboarding-escape-link";
import { OnboardingBackButton } from "@/components/onboarding/onboarding-back-button";
import { OnboardingStepViewed } from "@/components/onboarding/onboarding-step-viewed";
import { Suspense } from "react";
import { AuthStage } from "@/components/auth/auth-stage";
import { PixelStepper } from "@/components/onboarding/onboarding-stepper";
import { OnboardingScene } from "@/components/onboarding/onboarding-scene";

const stepPresentation = {
  project: { label: "Name your project", note: "One project per agent or product. Every run, tool call and cost lands in it.", sceneLabel: "An empty project box gets its name" },
  "api-key": { label: "Grab your key", note: "Your agent uses this key to talk to Uncoil. It is shown once, so save it now.", sceneLabel: "The key moves from your project to your .env file" },
  install: { label: "Send your first run", note: "Follow the steps, then run your agent once. This page lights up the moment Uncoil hears it.", sceneLabel: "Your agent sends a run that lands in your project as a row of bars" },
  waiting: { label: "Send your first run", note: "Run your agent once. This page lights up the moment Uncoil hears it.", sceneLabel: "Your agent sends a run that lands in your project as a row of bars" },
  success: { label: "You're live", note: "Your first run arrived. Open it and see every step as a map.", sceneLabel: "Your first run landed in your project as a row of bars" },
} satisfies Record<OnboardingStepId, { label: string; note: string; sceneLabel: string }>;

export function OnboardingShell({
  currentStep,
  children,
}: {
  currentStep: OnboardingStepId;
  children: React.ReactNode;
}) {
  const presentation = stepPresentation[currentStep];
  const activeIndex = getOnboardingStepIndex(currentStep);
  return (
    <AuthStage
      wide
      hideRegion
      scene={<OnboardingScene step={currentStep} />}
      eyebrow={activeIndex >= onboardingSteps.length ? "All steps done" : `Step ${activeIndex + 1} of ${onboardingSteps.length}`}
      title={presentation.label}
      body={presentation.note}
      sceneLabel={presentation.sceneLabel}
    >
      <Suspense fallback={null}>
        <OnboardingEscapeLink currentStep={currentStep} />
      </Suspense>
      <OnboardingStepViewed step={currentStep} />
      <div className="pt-8 lg:pt-0"><PixelStepper activeIndex={activeIndex} /></div>
      <div className="mt-8">
        <OnboardingBackButton currentStep={currentStep} />
        {children}
      </div>
    </AuthStage>
  );
}

export function OnboardingHeader({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className="mb-8 pb-2">
      <h2 className="font-pixel text-[clamp(2rem,5vw,3.25rem)] leading-[0.95] tracking-[-0.06em] text-black">
        {title}
      </h2>
      <p className="mt-4 max-w-xl font-sans text-sm leading-6 text-black/65 sm:text-base sm:leading-7">
        {description}
      </p>
    </div>
  );
}
