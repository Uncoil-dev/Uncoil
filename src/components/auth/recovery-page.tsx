"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { AuthFrame } from "./auth-frame";
import { AuthNightPanel } from "./auth-scene-shell";
import type { AuthPanel } from "./auth-panels";
import { PasswordRecoveryForm } from "./password-recovery-form";
import { RecoverySteps, type RecoveryStage } from "./recovery-steps";

/** Words for each stage: `title` and `line` sit on the paper above the form, `dark` heads the dark side. */
export const RECOVERY_COPY: Record<RecoveryStage, { title: string; line: string; dark: { title: string; body: string } }> = {
  request: {
    title: "Forgot your password",
    line: "Type the email you sign in with and we will send you a reset link.",
    dark: { title: "Back in a minute.", body: "Ask for a link, open the email, pick a new password. Your runs and traces stay right where they are." },
  },
  sent: {
    title: "Check your inbox",
    line: "If an account exists for this email, the link is on its way. Look in spam if it is not there in a minute.",
    dark: { title: "Link on its way.", body: "It works once and lasts one hour. Your alerts keep watching your agents while you are out." },
  },
  reset: {
    title: "Pick a new password",
    line: "Use at least 10 characters. You will sign in with it next.",
    dark: { title: "New password. Same history.", body: "Other devices get signed out, and every run you sent is still there." },
  },
  expired: {
    title: "That link has run out",
    line: "This link is missing, already used or more than an hour old.",
    dark: { title: "Ask for a fresh one.", body: "Reset links work once and last one hour, so an old one cannot be used by someone else." },
  },
};

const ALERTS = {
  src: "/images/product-screens/alerts-3.webp",
  w: 2000,
  h: 952,
  crop: { x: 0, y: 90, w: 2000, h: 360 },
  alt: "Uncoil alert rules for failing steps, failed runs, slow answers and daily spend, all still watching",
};

/** The forgot-password and reset-password pages: the stage picks the words and the lit stop on the step track. */
export function RecoveryPage({ mode }: { mode: "request" | "reset" }) {
  const searchParams = useSearchParams();
  const linkOk = Boolean(searchParams.get("token")) && searchParams.get("error") !== "INVALID_TOKEN";
  const [sent, setSent] = useState<string | null>(null);
  const stage: RecoveryStage = mode === "request" ? (sent ? "sent" : "request") : linkOk ? "reset" : "expired";
  const copy = RECOVERY_COPY[stage];
  const panel: AuthPanel = { ...copy.dark, picture: ALERTS, notes: [], rest: 0 };

  return (
    <AuthFrame
      next="sign-in"
      marks="recover"
      title={copy.title}
      line={copy.line}
      form={<PasswordRecoveryForm stage={stage} sentTo={sent} onSent={setSent} />}
      aside={
        <AuthNightPanel panel={panel}>
          <div className="mt-9 max-w-[560px] laptop:mt-6">
            <RecoverySteps stage={stage} />
          </div>
        </AuthNightPanel>
      }
      asideLabel="The three steps of a password reset"
    />
  );
}
