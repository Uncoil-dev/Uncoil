import { AuthStage } from "@/components/auth/auth-stage";
import { PasswordRecoveryForm } from "@/components/auth/password-recovery-form";
import { RecoveryScene } from "@/components/auth/status-scenes";

export default function ResetPasswordPage() {
  return (
    <AuthStage
      scene={<RecoveryScene stage="reset" />}
      eyebrow="New credentials"
      title="New password. Same history."
      body="A successful reset invalidates existing sessions and restores a clean boundary."
      sceneLabel="A reset key opening your account's lock"
    >
      <PasswordRecoveryForm mode="reset" />
    </AuthStage>
  );
}
