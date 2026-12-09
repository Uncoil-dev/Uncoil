"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { AuthStage } from "./auth-stage";
import { PasswordRecoveryForm } from "./password-recovery-form";
import { RecoverySteps, type RecoveryStage } from "./recovery-steps";

export const RECOVERY_COPY: Record<RecoveryStage, { eyebrow: string; title: string; body: string }> = {
  request: {
    eyebrow: "Password reset · step 1 of 3",
    title: "Locked out? Back in a minute.",
    body: "Ask for a link, open the email, pick a new password. Your runs and traces stay right where they are.",
  },
  sent: {
    eyebrow: "Password reset · step 2 of 3",
    title: "Check your inbox.",
    body: "If that email has an account, a reset link is on its way. It works once and lasts one hour.",
  },
  reset: {
    eyebrow: "Password reset · step 3 of 3",
    title: "New password. Same history.",
    body: "Pick a new password. Other devices get signed out, and every run you sent is still there.",
  },
  expired: {
    eyebrow: "Password reset · link expired",
    title: "That link has run out.",
    body: "Reset links work once and last one hour. Ask for a fresh one and you are back in a minute.",
  },
};

/** The forgot-password and reset-password pages: the stage decides the night panel's words and lit stop. */
export function RecoveryPage({ mode }: { mode: "request" | "reset" }) {
  const searchParams = useSearchParams();
  const linkOk = Boolean(searchParams.get("token")) && searchParams.get("error") !== "INVALID_TOKEN";
  const [sent, setSent] = useState<string | null>(null);
  const stage: RecoveryStage = mode === "request" ? (sent ? "sent" : "request") : linkOk ? "reset" : "expired";
  const copy = RECOVERY_COPY[stage];

  return (
    <AuthStage
      scene={<RecoverySteps stage={stage} />}
      mobileScene={<RecoverySteps stage={stage} tone="band" />}
      eyebrow={copy.eyebrow}
      title={copy.title}
      body={copy.body}
      sceneLabel="The three steps of a password reset"
      picture={{ src: "/images/product-screens/alerts-2.webp", alt: "Uncoil alerts: rules for failing tools, error rate, slow answers and daily spend, still watching while you reset your password", width: 2000, height: 952 }}
    >
      <PasswordRecoveryForm stage={stage} sentTo={sent} onSent={setSent} />
    </AuthStage>
  );
}
